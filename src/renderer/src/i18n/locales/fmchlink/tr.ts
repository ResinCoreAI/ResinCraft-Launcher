// Turkish. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting henüz ResinCraft Relay'de kullanılamıyor.",
  "servers.fmch.signInRelay": "FreeMcHosting'i kullanmak için Hesaplar'da bir Microsoft hesabı ya da Resin hesabıyla giriş yap.",
  "servers.fmch.linkWaiting": "Tarayıcındaki FreeMcHosting sayfasında bağlantıyı onayla. İşin bitince bu pencere kendiliğinden güncellenir.",
  "servers.fmch.error.pending": "Bağlantıyı FreeMcHosting'de onaylaman bekleniyor.",
  "servers.fmch.error.linkExpired": "Bağlantı çok uzun sürdü ya da süresi doldu. Bunu kapatıp yeniden dene.",
  "servers.fmch.error.linkCancelled": "Bağlantı FreeMcHosting'de iptal edildi.",
  "servers.fmch.error.unavailable": "FreeMcHosting henüz ResinCraft Relay'de kullanılamıyor.",
  "servers.fmch.error.needsAccount": "FreeMcHosting'i kullanmak için bir Microsoft hesabı ya da Resin hesabıyla giriş yap.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Oyuncular FreeMcHosting hesaplarını launcher'da bağlar ve FreeMcHosting sunucularını relay üzerinden yönetir; relay FreeMcHosting token'larını ve iş ortağı anahtarını saklar.",
  "servers.admin.fmch.notSetUp": "Bağlama kapalı: relay.toml'daki [fmch] altına {keys} değerlerini gir.",
  "servers.admin.fmch.noPartner": "[fmch] api_key ve api_base girilene kadar Microsoft oyuncuları için hesap oluşturma kapalı.",
  "servers.admin.fmch.callback": "FreeMcHosting oyuncuların tarayıcısını {url} adresine geri gönderir.",
  "servers.admin.fmch.linked": "Bağlı hesaplar",
  "servers.admin.fmch.calls": "Bugün FreeMcHosting çağrıları (UTC)",
  "servers.admin.fmch.errors": "Son hatalar",
  "servers.admin.fmch.players": "Bağlı oyuncular",
  "servers.admin.fmch.col.fmch": "FMCH hesabı",
  "servers.admin.fmch.col.linked": "Bağlandı",
  "servers.admin.fmch.col.last": "Son kullanım",
  "servers.admin.fmch.unlink": "Bağlantıyı kaldır",
  "servers.admin.fmch.unlinkTitle": "{name} bağlantısı kaldırılsın mı?",
  "servers.admin.fmch.unlinkBody": "FreeMcHosting hesabı {account} ayrılır: relay token'ını iptal edip unutur. Launcher'da yeniden bağlayabilir.",
  "servers.admin.fmch.unlinked": "{name} bağlantısı kaldırıldı",
  "servers.admin.fmch.empty": "Henüz kimse FreeMcHosting bağlamadı.",
  "servers.admin.fmch.noErrors": "Hata yok.",
}
export default dict
