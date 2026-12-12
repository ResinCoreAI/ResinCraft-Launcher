// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Escolha os arquivos para publicar",
  "community.files.pickMany": "Escolher arquivos",
  "community.files.pickManyHint": "Um ou mais arquivos, de no máximo {max} cada. A versão, as versões do Minecraft e os loaders são lidos dos arquivos.",
  "community.files.reading": "Lendo o arquivo…",
  "community.files.remove": "Remover este arquivo",
  "community.files.note.plugin": "Isso parece um plugin de servidor (plugin.yml), não um mod. Os jogadores não podem adicioná-lo a uma instância.",
  "community.files.note.noInfo": "Nada sobre versões foi encontrado neste arquivo. Preencha você mesmo.",
  "community.files.note.anyVersion": "O arquivo diz que roda em qualquer versão do Minecraft. Escolha as que você testou.",
  "community.files.note.trimmed": "Ele cobre mais de {max} versões do Minecraft, então as {max} mais novas foram escolhidas.",
  "community.files.mcAdd": "Adicionar versões",
  "community.files.mcSearch": "Buscar versões",
  "community.files.mcDone": "Pronto",
  "community.files.mcClear": "Limpar",
  "community.files.mcLine": "Todas as {line}",
  "community.files.mcNone": "Nenhuma escolhida ainda",
  "community.files.mcRemove": "Remover {version}",
  "community.files.sendMany": {"one": "Publicar {count} arquivo", "other": "Publicar {count} arquivos"},
  "community.files.addedMany": {"one": "{count} arquivo adicionado", "other": "{count} arquivos adicionados"},
  "community.files.tooMany": "No máximo {max} arquivos por vez",
  "community.files.needs": "Cada arquivo precisa de uma versão, versões do Minecraft e loaders",
  "community.files.sameVersion": "Arquivos com a mesma versão aparecem juntos.",
}

export default dict
