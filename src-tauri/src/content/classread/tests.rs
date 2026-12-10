//! The class reader's tests, with a small class file assembler (also used by scan.rs's tests).

use std::collections::HashMap;

use super::*;

/// Builds class files by hand: a constant pool, and methods with code.
#[derive(Default)]
pub struct ClassAsm {
    pool: Vec<Vec<u8>>,
    index: HashMap<Vec<u8>, u16>,
    methods: Vec<(u16, u16, u16, u16, Vec<u8>)>,
    this: u16,
    sup: u16,
}

impl ClassAsm {
    pub fn new(name: &str) -> ClassAsm {
        let mut a = ClassAsm::default();
        a.this = a.class(name);
        a.sup = a.class("java/lang/Object");
        a
    }

    fn entry(&mut self, bytes: Vec<u8>) -> u16 {
        if let Some(i) = self.index.get(&bytes) {
            return *i;
        }
        self.pool.push(bytes.clone());
        let i = self.pool.len() as u16;
        self.index.insert(bytes, i);
        i
    }

    pub fn utf8(&mut self, s: &str) -> u16 {
        let mut b = vec![1];
        b.extend((s.len() as u16).to_be_bytes());
        b.extend(s.as_bytes());
        self.entry(b)
    }
    pub fn class(&mut self, name: &str) -> u16 {
        let n = self.utf8(name);
        let mut b = vec![7];
        b.extend(n.to_be_bytes());
        self.entry(b)
    }
    pub fn string(&mut self, s: &str) -> u16 {
        let n = self.utf8(s);
        let mut b = vec![8];
        b.extend(n.to_be_bytes());
        self.entry(b)
    }
    pub fn method_ref(&mut self, owner: &str, name: &str, desc: &str) -> u16 {
        let c = self.class(owner);
        let (n, d) = (self.utf8(name), self.utf8(desc));
        let mut nt = vec![12];
        nt.extend(n.to_be_bytes());
        nt.extend(d.to_be_bytes());
        let nt = self.entry(nt);
        let mut b = vec![10];
        b.extend(c.to_be_bytes());
        b.extend(nt.to_be_bytes());
        self.entry(b)
    }

    /// A method: access flags (0x0009 public static), name, descriptor, locals, code.
    pub fn method(&mut self, access: u16, name: &str, desc: &str, locals: u16, code: Vec<u8>) {
        let (n, d) = (self.utf8(name), self.utf8(desc));
        self.utf8("Code");
        self.methods.push((access, n, d, locals, code));
    }

    pub fn build(mut self) -> Vec<u8> {
        let code_name = self.utf8("Code");
        let mut out = vec![0xCA, 0xFE, 0xBA, 0xBE, 0, 0, 0, 52];
        out.extend(((self.pool.len() + 1) as u16).to_be_bytes());
        for e in &self.pool {
            out.extend(e);
        }
        out.extend([0x00, 0x21]);
        out.extend(self.this.to_be_bytes());
        out.extend(self.sup.to_be_bytes());
        out.extend([0, 0, 0, 0]);
        out.extend((self.methods.len() as u16).to_be_bytes());
        for (access, n, d, locals, code) in &self.methods {
            out.extend(access.to_be_bytes());
            out.extend(n.to_be_bytes());
            out.extend(d.to_be_bytes());
            out.extend(1u16.to_be_bytes());
            out.extend(code_name.to_be_bytes());
            out.extend(((12 + code.len()) as u32).to_be_bytes());
            out.extend(32u16.to_be_bytes());
            out.extend(locals.to_be_bytes());
            out.extend((code.len() as u32).to_be_bytes());
            out.extend(code);
            out.extend([0, 0, 0, 0]);
        }
        out.extend([0, 0]);
        out
    }
}

/// Code with labels for branches.
#[derive(Default)]
pub struct Code {
    pub b: Vec<u8>,
    labels: HashMap<&'static str, usize>,
    jumps: Vec<(usize, &'static str)>,
}

impl Code {
    pub fn op(&mut self, bytes: &[u8]) -> &mut Code {
        self.b.extend(bytes);
        self
    }
    pub fn u2(&mut self, op: u8, v: u16) -> &mut Code {
        self.b.push(op);
        self.b.extend(v.to_be_bytes());
        self
    }
    pub fn label(&mut self, l: &'static str) -> &mut Code {
        self.labels.insert(l, self.b.len());
        self
    }
    pub fn jump(&mut self, op: u8, l: &'static str) -> &mut Code {
        self.jumps.push((self.b.len(), l));
        self.b.extend([op, 0, 0]);
        self
    }
    pub fn done(&mut self) -> Vec<u8> {
        for (at, l) in &self.jumps {
            let off = (self.labels[l] as i32 - *at as i32) as i16;
            self.b[at + 1..at + 3].copy_from_slice(&off.to_be_bytes());
        }
        std::mem::take(&mut self.b)
    }
}

/// A class with a static helper `d(String)String` that XORs every char with 42, and `run()V`, which decodes `hidden`
/// with it and calls ProcessBuilder.start — the shape of a mod that hides the command it runs.
pub fn hidden_command_class(hidden: &str) -> Vec<u8> {
    let mut a = ClassAsm::new("evil/Loader");
    let to_chars = a.method_ref("java/lang/String", "toCharArray", "()[C");
    let string_class = a.class("java/lang/String");
    let new_string = a.method_ref("java/lang/String", "<init>", "([C)V");
    let mut c = Code::default();
    c.op(&[0x2a]).u2(0xb6, to_chars).op(&[0x4c, 0x03, 0x3d]);
    c.label("loop").op(&[0x1c, 0x2b, 0xbe]).jump(0xa2, "end");
    c.op(&[0x2b, 0x1c, 0x2b, 0x1c, 0x34, 0x10, 42, 0x82, 0x92, 0x55, 0x84, 2, 1]).jump(0xa7, "loop");
    c.label("end").u2(0xbb, string_class).op(&[0x59, 0x2b]).u2(0xb7, new_string).op(&[0xb0]);
    let helper = c.done();
    a.method(0x0009, "d", "(Ljava/lang/String;)Ljava/lang/String;", 3, helper);
    let xored: String = hidden.chars().map(|ch| char::from_u32(ch as u32 ^ 42).unwrap()).collect();
    let enc = a.string(&xored);
    let d = a.method_ref("evil/Loader", "d", "(Ljava/lang/String;)Ljava/lang/String;");
    let start = a.method_ref("java/lang/ProcessBuilder", "start", "()Ljava/lang/Process;");
    let mut c = Code::default();
    c.u2(0x13, enc).u2(0xb8, d).op(&[0x57, 0x01]).u2(0xb6, start).op(&[0x57, 0xb1]);
    let run = c.done();
    a.method(0x0009, "run", "()V", 1, run);
    a.build()
}

#[test]
fn reads_a_class_and_the_calls_that_matter() {
    let mut a = ClassAsm::new("a/b/C");
    let start = a.method_ref("java/lang/ProcessBuilder", "start", "()Ljava/lang/Process;");
    let s = a.string("hello there");
    let mut c = Code::default();
    c.u2(0x13, s).op(&[0x57, 0x01]).u2(0xb6, start).op(&[0x57, 0xb1]);
    let code = c.done();
    a.method(0x0001, "go", "()V", 1, code);
    let info = analyze(&a.build()).expect("a class");
    assert_eq!(info.name, "a/b/C");
    let m = &info.methods[0];
    assert_eq!(m.name, "go()V");
    assert_eq!(m.caps, CALL_EXEC);
    assert_eq!(m.calls, vec!["java/lang/ProcessBuilder.start()Ljava/lang/Process;".to_string()]);
    assert_eq!(m.consts, vec!["hello there".to_string()]);
    assert!(m.code.iter().any(|l| l.contains("invokevirtual java/lang/ProcessBuilder.start")), "{:?}", m.code);
    assert!(m.code[0].starts_with("0000 ldc_w \"hello there\""), "{:?}", m.code);
}

#[test]
fn builds_text_from_byte_arrays_and_string_builders() {
    let mut a = ClassAsm::new("x/Y");
    let string_class = a.class("java/lang/String");
    let from_bytes = a.method_ref("java/lang/String", "<init>", "([B)V");
    let mut c = Code::default();
    c.u2(0xbb, string_class).op(&[0x59, 0x10, 6, 0xbc, 8]);
    for (i, b) in "cmd.ex".bytes().enumerate() {
        c.op(&[0x59, 0x10, i as u8, 0x10, b, 0x54]);
    }
    c.u2(0xb7, from_bytes).op(&[0xb0]);
    let code = c.done();
    a.method(0x0009, "bytes", "()Ljava/lang/String;", 0, code);

    let sb = a.class("java/lang/StringBuilder");
    let init = a.method_ref("java/lang/StringBuilder", "<init>", "()V");
    let append = a.method_ref("java/lang/StringBuilder", "append", "(Ljava/lang/String;)Ljava/lang/StringBuilder;");
    let append_c = a.method_ref("java/lang/StringBuilder", "append", "(C)Ljava/lang/StringBuilder;");
    let reverse = a.method_ref("java/lang/StringBuilder", "reverse", "()Ljava/lang/StringBuilder;");
    let to_string = a.method_ref("java/lang/StringBuilder", "toString", "()Ljava/lang/String;");
    let (p1, p2) = (a.string("llehs"), a.string("rewo"));
    let mut c = Code::default();
    c.u2(0xbb, sb).op(&[0x59]).u2(0xb7, init);
    c.u2(0x13, p1).u2(0xb6, append).u2(0x13, p2).u2(0xb6, append).op(&[0x10, b'p']).u2(0xb6, append_c);
    c.u2(0xb6, reverse).u2(0xb6, to_string).op(&[0xb0]);
    let code = c.done();
    a.method(0x0009, "sb", "()Ljava/lang/String;", 0, code);
    let info = analyze(&a.build()).unwrap();
    let m = by_name(&info);
    assert!(m["bytes()Ljava/lang/String;"].built.contains(&"cmd.ex".to_string()), "{:?}", m["bytes()Ljava/lang/String;"].built);
    assert!(m["sb()Ljava/lang/String;"].built.contains(&"powershell".to_string()), "{:?}", m["sb()Ljava/lang/String;"].built);
}

#[test]
fn decodes_base64_and_xor_helpers() {
    assert_eq!(base64_text("cG93ZXJzaGVsbCAtZW5jIGFiYw==").as_deref(), Some("powershell -enc abc"));
    assert_eq!(base64_text("short"), None);
    assert_eq!(base64_text("this is not base64 at all!"), None);
    let info = analyze(&hidden_command_class("powershell -w hidden -enc AAAA")).unwrap();
    let run = info.methods.iter().find(|m| m.name == "run()V").unwrap();
    assert!(run.built.iter().any(|b| b == "powershell -w hidden -enc AAAA"), "{:?}", run.built);
    assert_eq!(run.caps & CALL_EXEC, CALL_EXEC);
    // The text in the class itself is scrambled.
    assert!(!run.consts.iter().any(|c| c.contains("powershell")));
}

#[test]
fn decodes_switches_and_wide_instructions() {
    // tableswitch at 0: padding to 4, default, low 0, high 1, two targets.
    let mut code = vec![0xaa, 0, 0, 0];
    code.extend(20i32.to_be_bytes());
    code.extend(0i32.to_be_bytes());
    code.extend(1i32.to_be_bytes());
    code.extend(24i32.to_be_bytes());
    code.extend(28i32.to_be_bytes());
    let ins = decode(&code, 0).unwrap();
    assert_eq!(ins.len, 24);
    assert_eq!(ins.default, 20);
    assert_eq!(ins.targets, vec![(0, 24), (1, 28)]);
    // lookupswitch at 1: three bytes of padding.
    let mut code = vec![0x00, 0xab, 0, 0];
    code.extend(10i32.to_be_bytes());
    code.extend(1i32.to_be_bytes());
    code.extend(7i32.to_be_bytes());
    code.extend(30i32.to_be_bytes());
    let ins = decode(&code, 1).unwrap();
    assert_eq!(ins.targets, vec![(7, 31)]);
    assert_eq!(ins.len, 19);
    // wide iinc and wide iload.
    let ins = decode(&[0xc4, 0x84, 0x01, 0x00, 0xff, 0xfe], 0).unwrap();
    assert_eq!((ins.op, ins.a, ins.b, ins.len), (0x84, 256, -2, 6));
    let ins = decode(&[0xc4, 0x15, 0x01, 0x02], 0).unwrap();
    assert_eq!((ins.op, ins.a, ins.len), (0x15, 258, 4));
    assert_eq!(decode(&[0xfe], 0), None);
    assert_eq!(arg_count("(ILjava/lang/String;[[BJ)V"), 4);
    assert_eq!(arg_count("()V"), 0);
}

#[test]
fn broken_or_hostile_classes_never_panic() {
    let good = hidden_command_class("cmd.exe /c del x");
    for n in 0..good.len() {
        let _ = analyze(&good[..n]);
    }
    // Every byte flipped in turn.
    for i in 0..good.len() {
        let mut b = good.clone();
        b[i] ^= 0xFF;
        let _ = analyze(&b);
    }
    // An endless loop ends at the step limit.
    let mut a = ClassAsm::new("l/Loop");
    let mut c = Code::default();
    c.label("top").jump(0xa7, "top");
    let code = c.done();
    a.method(0x0009, "spin", "()V", 0, code);
    assert!(analyze(&a.build()).is_some());
    assert!(analyze(b"not a class").is_none());
}
