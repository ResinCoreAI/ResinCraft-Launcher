//! The encrypted tunnel between two launchers. Each game connection gets its own Noise session
//! (Noise_NNpsk0_25519_ChaChaPoly_SHA256): fresh X25519 keys on both sides for forward secrecy, and the code's secret
//! as the pre-shared key, so only someone holding the code can finish the handshake. Whatever carries the bytes (the
//! internet, ResinCraft Relay) sees ciphertext. Frames are a big-endian u16 length and a Noise message; counters are
//! implicit, so an altered, replayed, dropped or reordered frame fails to decrypt and ends the connection.
//!
//! Post-quantum (tunnel 2): before the Noise handshake the friend sends a fresh ML-KEM-768 key (FIPS 203) and the host
//! answers with a ciphertext for it. The shared key from that exchange goes into the pre-shared key together with the
//! code's secret, and both messages go into the Noise prologue, so a swapped key or ciphertext fails the handshake.
//! Someone who records the traffic today and breaks X25519 later with a quantum computer still lacks the ML-KEM key,
//! so the session stays closed to them (hybrid: it is at least as strong as either half).
//!
//! Older launchers only speak tunnel 1 (X25519 alone). A host here still accepts them; a friend here asks for tunnel 2
//! first and only falls back to tunnel 1 when the host closes the connection without answering (`NoPqAnswer`, see
//! guest.rs). That fallback is a downgrade path someone on the wire could force, so remove it once launchers older
//! than tunnel 2 are gone.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, bail, Result};
use ml_kem::kem::{Decapsulate, Encapsulate, Kem, KeyExport, TryKeyInit};
use ml_kem::{EncapsulationKey768, MlKem768};
use sha2::{Digest, Sha256};
use snow::{Builder, HandshakeState, StatelessTransportState};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};

const PATTERN: &str = "Noise_NNpsk0_25519_ChaChaPoly_SHA256";
const PROLOGUE: &[u8] = b"ResinCraft friend tunnel 1";
const PROLOGUE_PQ: &[u8] = b"ResinCraft friend tunnel 2";
/// Starts the friend's ML-KEM key, so a host can tell it from a tunnel 1 handshake (which is at most 128 bytes).
const PQ_HELLO: &[u8] = b"RC-PQ1";
const EK_LEN: usize = 1184;
const CT_LEN: usize = 1088;
/// The longest Noise handshake message either side sends here.
const NOISE_MAX: usize = 128;
const TAG: usize = 16;
const MAX_FRAME: usize = 65535;
const CHUNK: usize = MAX_FRAME - TAG;
pub const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(10);

fn key(secret: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(b"resincraft-friend-key");
    h.update(secret);
    h.finalize().into()
}

/// Tunnel 2's pre-shared key: the code's secret and the ML-KEM shared key.
fn pq_key(secret: &[u8], shared: &[u8]) -> [u8; 32] {
    let mut h = Sha256::new();
    h.update(b"resincraft-friend-key-pq");
    h.update((secret.len() as u32).to_be_bytes());
    h.update(secret);
    h.update(shared);
    h.finalize().into()
}

fn builder<'a>(psk: &'a [u8; 32], prologue: &'a [u8]) -> Result<Builder<'a>> {
    Ok(Builder::new(PATTERN.parse()?).prologue(prologue)?.psk(0, psk)?)
}

async fn read_frame<R: AsyncRead + Unpin>(r: &mut R, buf: &mut Vec<u8>) -> std::io::Result<()> {
    let len = r.read_u16().await? as usize;
    buf.resize(len, 0);
    r.read_exact(buf).await?;
    Ok(())
}

async fn write_frame<W: AsyncWrite + Unpin>(w: &mut W, frame: &[u8]) -> std::io::Result<()> {
    let mut out = Vec::with_capacity(frame.len() + 2);
    out.extend_from_slice(&(frame.len() as u16).to_be_bytes());
    out.extend_from_slice(frame);
    w.write_all(&out).await?;
    w.flush().await
}

/// The two directions' keys after a handshake.
pub struct Keys {
    state: Arc<StatelessTransportState>,
}

/// The host closed the connection without answering the post-quantum hello: a launcher older than tunnel 2 (or an
/// invite that ended). The friend may try again with `connect_classic`.
#[derive(Debug)]
pub struct NoPqAnswer;

impl std::fmt::Display for NoPqAnswer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the host didn't answer the post-quantum handshake")
    }
}

impl std::error::Error for NoPqAnswer {}

async fn initiate<S: AsyncRead + AsyncWrite + Unpin>(io: &mut S, mut hs: HandshakeState) -> Result<Keys> {
    let mut msg = [0u8; NOISE_MAX];
    let n = hs.write_message(&[], &mut msg)?;
    write_frame(io, &msg[..n]).await?;
    let mut frame = Vec::new();
    read_frame(io, &mut frame).await?;
    let mut payload = [0u8; NOISE_MAX];
    hs.read_message(&frame, &mut payload)?;
    Ok(Keys { state: Arc::new(hs.into_stateless_transport_mode()?) })
}

async fn respond<S: AsyncRead + AsyncWrite + Unpin>(io: &mut S, mut hs: HandshakeState, first: &[u8]) -> Result<Keys> {
    if first.len() > NOISE_MAX {
        bail!("handshake too long");
    }
    let mut payload = [0u8; NOISE_MAX];
    hs.read_message(first, &mut payload)?;
    let mut msg = [0u8; NOISE_MAX];
    let n = hs.write_message(&[], &mut msg)?;
    write_frame(io, &msg[..n]).await?;
    Ok(Keys { state: Arc::new(hs.into_stateless_transport_mode()?) })
}

/// The friend's side of the handshake: tunnel 2 (X25519 + ML-KEM-768). Fails with `NoPqAnswer` when the host closes
/// without answering the hello.
pub async fn connect<S: AsyncRead + AsyncWrite + Unpin>(io: &mut S, secret: &[u8]) -> Result<Keys> {
    let (dk, ek) = MlKem768::generate_keypair();
    let ek = ek.to_bytes();
    write_frame(io, &[PQ_HELLO, ek.as_slice()].concat()).await?;
    let mut ct = Vec::new();
    if read_frame(io, &mut ct).await.is_err() {
        return Err(NoPqAnswer.into());
    }
    if ct.len() != CT_LEN {
        bail!("unexpected answer to the post-quantum hello");
    }
    let shared = dk.decapsulate_slice(&ct).map_err(|_| anyhow!("bad ML-KEM ciphertext"))?;
    let psk = pq_key(secret, shared.as_slice());
    let prologue = [PROLOGUE_PQ, ek.as_slice(), &ct].concat();
    initiate(io, builder(&psk, &prologue)?.build_initiator()?).await
}

/// The friend's side for hosts older than tunnel 2 (X25519 alone).
pub async fn connect_classic<S: AsyncRead + AsyncWrite + Unpin>(io: &mut S, secret: &[u8]) -> Result<Keys> {
    let psk = key(secret);
    initiate(io, builder(&psk, PROLOGUE)?.build_initiator()?).await
}

/// The host's side: tunnel 2, or tunnel 1 for older launchers. Fails when the other side doesn't hold the secret.
pub async fn accept<S: AsyncRead + AsyncWrite + Unpin>(io: &mut S, secret: &[u8]) -> Result<Keys> {
    let mut frame = Vec::new();
    read_frame(io, &mut frame).await?;
    if frame.len() == PQ_HELLO.len() + EK_LEN && frame.starts_with(PQ_HELLO) {
        let ek_bytes = &frame[PQ_HELLO.len()..];
        let ek = EncapsulationKey768::new_from_slice(ek_bytes).map_err(|_| anyhow!("bad ML-KEM key"))?;
        let (ct, shared) = ek.encapsulate();
        write_frame(io, ct.as_slice()).await?;
        let psk = pq_key(secret, shared.as_slice());
        let prologue = [PROLOGUE_PQ, ek_bytes, ct.as_slice()].concat();
        let hs = builder(&psk, &prologue)?.build_responder()?;
        let mut first = Vec::new();
        read_frame(io, &mut first).await?;
        return respond(io, hs, &first).await;
    }
    let psk = key(secret);
    let hs = builder(&psk, PROLOGUE)?.build_responder()?;
    respond(io, hs, &frame).await
}

async fn seal<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(plain: &mut R, sealed: &mut W, keys: &StatelessTransportState) -> Result<()> {
    let mut buf = vec![0u8; CHUNK.min(32 * 1024)];
    let mut out = vec![0u8; MAX_FRAME];
    let mut nonce = 0u64;
    loop {
        let n = plain.read(&mut buf).await?;
        if n == 0 {
            return Ok(());
        }
        let m = keys.write_message(nonce, &buf[..n], &mut out)?;
        nonce += 1;
        write_frame(sealed, &out[..m]).await?;
    }
}

async fn open<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(sealed: &mut R, plain: &mut W, keys: &StatelessTransportState) -> Result<()> {
    open_from(sealed, plain, keys, 0).await
}

/// `open`, from the frame numbered `nonce` on (the ones before it were read already).
async fn open_from<R: AsyncRead + Unpin, W: AsyncWrite + Unpin>(sealed: &mut R, plain: &mut W, keys: &StatelessTransportState, mut nonce: u64) -> Result<()> {
    let mut frame = Vec::with_capacity(32 * 1024);
    let mut out = vec![0u8; MAX_FRAME];
    loop {
        match read_frame(sealed, &mut frame).await {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => return Ok(()),
            Err(e) => return Err(e.into()),
        }
        let n = keys.read_message(nonce, &frame, &mut out)?;
        nonce += 1;
        plain.write_all(&out[..n]).await?;
        plain.flush().await?;
    }
}

/// The friend's first message after the handshake. The host reads it before choosing where the tunnel goes: a game
/// (a Minecraft handshake) or the friend's launcher asking about mods (friends/joinmods.rs). Hand it to `pump_after`.
pub async fn first_message<R: AsyncRead + Unpin>(sealed: &mut R, keys: &Keys) -> Result<Vec<u8>> {
    let mut frame = Vec::new();
    read_frame(sealed, &mut frame).await?;
    let mut out = vec![0u8; MAX_FRAME];
    let n = keys.state.read_message(0, &frame, &mut out)?;
    out.truncate(n);
    Ok(out)
}

/// Carries `plain` (the game's connection) over `sealed` until either side closes or a frame fails to decrypt.
pub async fn pump<A, B>(sealed: B, plain: A, keys: Keys) -> Result<()>
where
    A: AsyncRead + AsyncWrite + Unpin,
    B: AsyncRead + AsyncWrite + Unpin,
{
    pump_inner(sealed, plain, keys, None).await
}

/// `pump` after `first_message`: what it returned goes to `plain` first.
pub async fn pump_after<A, B>(sealed: B, plain: A, keys: Keys, first: Vec<u8>) -> Result<()>
where
    A: AsyncRead + AsyncWrite + Unpin,
    B: AsyncRead + AsyncWrite + Unpin,
{
    pump_inner(sealed, plain, keys, Some(first)).await
}

async fn pump_inner<A, B>(sealed: B, plain: A, keys: Keys, first: Option<Vec<u8>>) -> Result<()>
where
    A: AsyncRead + AsyncWrite + Unpin,
    B: AsyncRead + AsyncWrite + Unpin,
{
    let (mut sealed_r, mut sealed_w) = tokio::io::split(sealed);
    let (mut plain_r, mut plain_w) = tokio::io::split(plain);
    let state = keys.state.clone();
    let start = match first {
        Some(first) => {
            plain_w.write_all(&first).await?;
            plain_w.flush().await?;
            1
        }
        None => 0,
    };
    let ended = tokio::select! {
        r = seal(&mut plain_r, &mut sealed_w, &state) => r,
        r = open_from(&mut sealed_r, &mut plain_w, &state, start) => r,
    };
    let _ = sealed_w.shutdown().await;
    let _ = plain_w.shutdown().await;
    ended
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::duplex;

    async fn pair(a: &[u8], b: &[u8]) -> (Result<Keys>, Result<Keys>, tokio::io::DuplexStream, tokio::io::DuplexStream) {
        let (mut l, mut r) = duplex(4096);
        let (ka, kb) = tokio::join!(
            async { tokio::time::timeout(Duration::from_secs(2), connect(&mut l, a)).await.unwrap_or_else(|_| Err(anyhow!("timed out"))) },
            async { tokio::time::timeout(Duration::from_secs(2), accept(&mut r, b)).await.unwrap_or_else(|_| Err(anyhow!("timed out"))) }
        );
        (ka, kb, l, r)
    }

    /// One side's game traffic arrives at the other, both ways, and the wire never holds the plain bytes.
    #[tokio::test]
    async fn carries_data_both_ways_encrypted() {
        let (mut ka, kb, _l, _r) = pair(b"secret", b"secret").await;
        let ka = ka.take_keys();
        let kb = kb.unwrap();
        let (mut game, game_side) = duplex(1 << 20);
        let (mut server, server_side) = duplex(1 << 20);

        // Everything crossing the wire goes through this tap.
        let (tap_l, mut tap_l_far) = duplex(1 << 20);
        let (tap_r, mut tap_r_far) = duplex(1 << 20);
        let seen = Arc::new(std::sync::Mutex::new(Vec::<u8>::new()));
        let tap_seen = seen.clone();
        tokio::spawn(async move {
            let mut a = [0u8; 8192];
            let mut b = [0u8; 8192];
            loop {
                tokio::select! {
                    Ok(n) = tap_l_far.read(&mut a) => { if n == 0 { break } tap_seen.lock().unwrap().extend_from_slice(&a[..n]); tap_r_far.write_all(&a[..n]).await.unwrap(); }
                    Ok(n) = tap_r_far.read(&mut b) => { if n == 0 { break } tap_seen.lock().unwrap().extend_from_slice(&b[..n]); tap_l_far.write_all(&b[..n]).await.unwrap(); }
                }
            }
        });
        tokio::spawn(pump(tap_l, game_side, ka));
        tokio::spawn(pump(tap_r, server_side, kb));

        let big: Vec<u8> = b"minecraft-login-packet ".iter().copied().cycle().take(200_000).collect();
        game.write_all(&big).await.unwrap();
        let mut got = vec![0u8; big.len()];
        server.read_exact(&mut got).await.unwrap();
        assert_eq!(got, big);
        server.write_all(b"chunk data").await.unwrap();
        let mut back = [0u8; 10];
        game.read_exact(&mut back).await.unwrap();
        assert_eq!(&back, b"chunk data");
        let wire = seen.lock().unwrap();
        assert!(wire.len() > big.len());
        assert!(!wire.windows(9).any(|w| w == b"minecraft"), "plain text on the wire");
    }

    #[tokio::test]
    async fn a_wrong_secret_never_finishes() {
        let (ka, kb, _l, _r) = pair(b"secret", b"other").await;
        assert!(kb.is_err(), "the host refuses");
        assert!(ka.is_err(), "the friend gets nothing back");
    }

    /// A flipped bit, a replayed frame and a dropped frame each end the connection.
    #[tokio::test]
    async fn tampering_ends_the_connection() {
        for attack in ["flip", "replay", "drop"] {
            let (mut ka, kb, _l, _r) = pair(b"s", b"s").await;
            let ka = ka.take_keys();
            let kb = kb.unwrap();
            // Two sealed frames.
            let mut wire = Vec::new();
            let mut plain: &[u8] = b"one";
            let _ = seal(&mut plain, &mut wire, &ka.state).await;
            let first = wire.clone();
            let mut second = Vec::new();
            let mut out = vec![0u8; 256];
            let m = ka.state.write_message(1, b"two", &mut out).unwrap();
            write_frame(&mut second, &out[..m]).await.unwrap();

            let bytes = match attack {
                "flip" => {
                    let mut f = first.clone();
                    *f.last_mut().unwrap() ^= 1;
                    f
                }
                "replay" => [first.clone(), first.clone()].concat(),
                _ => second.clone(),
            };
            let mut got = Vec::new();
            let r = open(&mut bytes.as_slice(), &mut got, &kb.state).await;
            assert!(r.is_err(), "{attack} went through");
        }
    }

    /// What one side seals, the other opens.
    async fn roundtrip(a: &Keys, b: &Keys) {
        let mut wire = Vec::new();
        let mut plain: &[u8] = b"hello";
        seal(&mut plain, &mut wire, &a.state).await.unwrap();
        let mut got = Vec::new();
        open(&mut wire.as_slice(), &mut got, &b.state).await.unwrap();
        assert_eq!(got, b"hello");
    }

    /// A host as launchers before tunnel 2 were: X25519 alone, and anything over 128 bytes ends the connection.
    async fn old_accept<S: AsyncRead + AsyncWrite + Unpin>(io: &mut S, secret: &[u8]) -> Result<Keys> {
        let psk = key(secret);
        let hs = builder(&psk, PROLOGUE)?.build_responder()?;
        let mut frame = Vec::new();
        read_frame(io, &mut frame).await?;
        respond(io, hs, &frame).await
    }

    fn within<T>(f: impl std::future::Future<Output = Result<T>>) -> impl std::future::Future<Output = Result<T>> {
        async move { tokio::time::timeout(Duration::from_secs(2), f).await.unwrap_or_else(|_| Err(anyhow!("timed out"))) }
    }

    /// The handshake between friend and host through a middleman who changes the `index`th frame one side sends.
    async fn through_middleman(from_friend: bool, index: usize, change: fn(&mut Vec<u8>)) -> (Result<Keys>, Result<Keys>) {
        let (friend_io, friend_far) = duplex(1 << 16);
        let (host_far, host_io) = duplex(1 << 16);
        let (mut fr, mut fw) = tokio::io::split(friend_far);
        let (mut hr, mut hw) = tokio::io::split(host_far);
        tokio::spawn(async move {
            let mut frame = Vec::new();
            let mut n = 0;
            while read_frame(&mut fr, &mut frame).await.is_ok() {
                if from_friend && n == index {
                    change(&mut frame);
                }
                n += 1;
                if write_frame(&mut hw, &frame).await.is_err() {
                    break;
                }
            }
        });
        tokio::spawn(async move {
            let mut frame = Vec::new();
            let mut n = 0;
            while read_frame(&mut hr, &mut frame).await.is_ok() {
                if !from_friend && n == index {
                    change(&mut frame);
                }
                n += 1;
                if write_frame(&mut fw, &frame).await.is_err() {
                    break;
                }
            }
        });
        tokio::join!(
            within(async move {
                let mut io = friend_io;
                connect(&mut io, b"secret").await
            }),
            within(async move {
                let mut io = host_io;
                accept(&mut io, b"secret").await
            })
        )
    }

    /// Both sides of this launcher use tunnel 2.
    #[tokio::test]
    async fn friends_use_the_post_quantum_tunnel() {
        let (ka, kb) = through_middleman(true, usize::MAX, |_| {}).await;
        roundtrip(&ka.unwrap(), &kb.unwrap()).await;
    }

    /// A changed ML-KEM key, a changed ciphertext or a key swapped for someone else's each fail the handshake, even
    /// though both sides hold the code.
    #[tokio::test]
    async fn a_changed_post_quantum_exchange_never_finishes() {
        fn flip_last(f: &mut Vec<u8>) {
            *f.last_mut().unwrap() ^= 1;
        }
        fn swap_key(f: &mut Vec<u8>) {
            let (_, ek) = MlKem768::generate_keypair();
            *f = [PQ_HELLO, ek.to_bytes().as_slice()].concat();
        }
        for (from_friend, change, what) in
            [(true, flip_last as fn(&mut Vec<u8>), "key"), (false, flip_last, "ciphertext"), (true, swap_key, "swapped key")]
        {
            let (ka, kb) = through_middleman(from_friend, 0, change).await;
            assert!(ka.is_err() && kb.is_err(), "a changed {what} went through");
        }
    }

    /// A launcher from before tunnel 2 joins a host here with tunnel 1.
    #[tokio::test]
    async fn an_older_friend_still_gets_in() {
        let (mut l, mut r) = duplex(4096);
        let (ka, kb) = tokio::join!(within(connect_classic(&mut l, b"s")), within(accept(&mut r, b"s")));
        roundtrip(&ka.unwrap(), &kb.unwrap()).await;
    }

    /// A host from before tunnel 2 closes on the hello; the friend sees `NoPqAnswer` and gets in with tunnel 1.
    #[tokio::test]
    async fn an_older_host_closes_and_the_friend_falls_back() {
        let (mut l, r) = duplex(8192);
        let host = tokio::spawn(async move {
            let mut r = r;
            old_accept(&mut r, b"s").await.is_err()
        });
        let err = within(connect(&mut l, b"s")).await.err().expect("an old host can't answer");
        assert!(err.downcast_ref::<NoPqAnswer>().is_some(), "{err}");
        assert!(host.await.unwrap(), "the old host refused the hello");

        let (mut l, mut r) = duplex(4096);
        let (ka, kb) = tokio::join!(within(connect_classic(&mut l, b"s")), within(old_accept(&mut r, b"s")));
        roundtrip(&ka.unwrap(), &kb.unwrap()).await;
    }

    trait TakeKeys {
        fn take_keys(&mut self) -> Keys;
    }
    impl TakeKeys for Result<Keys> {
        fn take_keys(&mut self) -> Keys {
            std::mem::replace(self, Err(anyhow!("taken"))).unwrap()
        }
    }
}
