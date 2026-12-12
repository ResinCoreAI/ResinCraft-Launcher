// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Paylaşılacak dosyaları seç",
  "community.files.pickMany": "Dosya seç",
  "community.files.pickManyHint": "Bir veya daha fazla dosya, her biri en fazla {max}. Sürüm, Minecraft sürümleri ve yükleyiciler dosyalardan okunur.",
  "community.files.reading": "Dosya okunuyor…",
  "community.files.remove": "Bu dosyayı çıkar",
  "community.files.note.plugin": "Bu bir mod değil, sunucu eklentisi (plugin.yml) gibi görünüyor. Oyuncular bunu bir örneğe ekleyemez.",
  "community.files.note.noInfo": "Bu dosyada sürümlerle ilgili bir şey bulunamadı. Kendin doldur.",
  "community.files.note.anyVersion": "Dosya her Minecraft sürümünde çalıştığını söylüyor. Denediklerini seç.",
  "community.files.note.trimmed": "{max} taneden fazla Minecraft sürümünü kapsıyor, bu yüzden en yeni {max} tanesi seçildi.",
  "community.files.mcAdd": "Sürüm ekle",
  "community.files.mcSearch": "Sürüm ara",
  "community.files.mcDone": "Tamam",
  "community.files.mcClear": "Temizle",
  "community.files.mcLine": "Tüm {line}",
  "community.files.mcNone": "Henüz seçilmedi",
  "community.files.mcRemove": "{version} çıkar",
  "community.files.sendMany": {"one": "{count} dosya paylaş", "other": "{count} dosya paylaş"},
  "community.files.addedMany": {"one": "{count} dosya eklendi", "other": "{count} dosya eklendi"},
  "community.files.tooMany": "Bir seferde en fazla {max} dosya",
  "community.files.needs": "Her dosyanın bir sürümü, Minecraft sürümleri ve yükleyicileri olmalı",
  "community.files.sameVersion": "Aynı sürümdeki dosyalar birlikte gösterilir.",
}

export default dict
