// Turkish. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Katılınca uyandır',
  'together.wake.hint':
    'Sunucu uykudayken {address} üzerinden katılan oyuncular onu başlatır. ResinCraft’tan katılanlar sunucu açılır açılmaz girer; diğerlerinden yaklaşık bir dakika sonra tekrar katılmaları istenir. Her başlatma FreeMcHosting kredilerini kullanır.',
  'together.wake.credits': '{credits} kredin var.',
  'together.wake.off': 'Kapalı',
  'together.wake.friends': 'Arkadaşlar ve beyaz liste',
  'together.wake.anyone': 'Herkes',
  'together.wake.set.off': 'Artık kimse {address} adresine katılarak sunucuyu uyandıramaz',
  'together.wake.set.friends': 'Artık arkadaşların ve beyaz listedeki oyuncular {address} adresine katılarak sunucuyu uyandırabilir',
  'together.wake.set.anyone': 'Artık herkes {address} adresine katılarak sunucuyu uyandırabilir',

  'together.host.button': 'Sunucu aç',
  'together.host.buttonHint': 'Bu kurulumu bu bilgisayarda ya da FreeMcHosting’de sunucu olarak aç',
  'together.host.create': 'Oluştur ve yükle',
  'together.host.fmchHint':
    'Sunucu oluşturulunca {name} kurulumunun modları ve yapılandırmaları yüklenir. Yalnızca oyun penceresinde çalışan modlar dışarıda kalır.',
  'together.host.fmchNo':
    'FreeMcHosting bir kurulumdan yalnızca vanilya ve Fabric sunucuları çalıştırabilir. {name} için sunucuyu bunun yerine bu bilgisayarda aç.',
  'together.host.onPc': 'Bu bilgisayarda',
  'together.host.uploaded': 'Dosyalar artık {name} üzerinde',
  'together.host.failed': 'Dosyalar {name} sunucusuna yüklenemedi: {error}',
  'together.host.ready': '{name} hazır',
  'together.host.openServer': 'Sunucuyu aç',
  'together.host.sendTitle': 'Kurulumu arkadaşlarına gönder',
  'together.host.sendHint':
    'Sohbetten gönder: aynı modlarla kütüphanelerine gelir, böylece hemen katılabilirler.',
  'together.host.send': 'Gönder: {name}',
  'together.host.addressTitle': 'Onlara adresi ver',
  'together.host.addressFmch':
    'Sunucunun sayfasında bir ResinCraft adresi seç. Arkadaşların bu adresle katılır; sunucu uykudaysa bu adrese katılmak onu başlatır.',
  'together.host.addressPc': 'Sunucuyu başlat: arkadaşlarının katılacağı adres sunucunun sayfasında görünür.',
  'together.sync.from': 'Şundan oluşturuldu',
  'together.sync.hint':
    'Eşitle, kurulumun modlarını ve yapılandırmalarını yeniden yükler ve kurulumda artık olmayan modları kaldırır. Kullanmak için sunucuyu yeniden başlat.',
  'together.sync.button': 'Eşitle',
  'together.sync.done': '{name}, kurulumuyla eşitlendi',
  'together.host.droppedHint': 'Bunlar yalnızca oyun penceresinde çalışır. Arkadaşların gönderdiğin kurulumda onları korur.',

  'engine.fmch.wake.title': '{address} başlatılıyor',
  'engine.fmch.wake.knocking': 'Sunucudan başlaması isteniyor…',
  'engine.fmch.wake.starting': 'Sunucu başlıyor… {secs} sn',
  'engine.fmch.wake.said': 'Sunucu başlamadı: {reason}',
  'engine.fmch.host.title': '{name} FreeMcHosting’de sunucu olarak açılıyor',
  'engine.fmch.host.building': 'Sunucu dosyaları hazırlanıyor…',
  'engine.fmch.software.title': '{name}, {software} {version} sürümüne geçiriliyor',
  'engine.fmch.software.getting': '{software} {version} alınıyor…',
  'engine.fmch.software.stopping': 'Sunucu durduruluyor…',
  'engine.fmch.software.starting': 'Sunucu başlatılıyor…',
  'engine.fmch.software.unsupported': 'Başlatıcı {software} yazılımını bir FreeMcHosting sunucusuna kuramaz.',
  'engine.fmch.host.uploading': '{file} yükleniyor',
  'engine.fmch.host.tooBig': '{file}, FreeMcHosting’e yüklemek için çok büyük.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting bir kurulumdan yalnızca vanilya ve Fabric sunucuları çalıştırabilir. Bu {loader} kurulumunu bunun yerine bu bilgisayarda sunucu olarak aç.',
  'engine.fmch.wake.notStarted':
    'Sunucu başlamadı. Sahibi onu uyandırmana izin vermiyor olabilir ya da FreeMcHosting kredisi bitmiş olabilir.'
}

export default dict
