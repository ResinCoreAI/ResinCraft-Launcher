// Brazilian Portuguese. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Bibliotecas de jogos",
  'gamelib.lead':
    "Guarde instâncias em mais de uma unidade. Cada biblioteca de jogos guarda instâncias inteiras (mundos, mods, configurações); os arquivos compartilhados do Minecraft ficam na biblioteca principal. Você escolhe uma biblioteca de jogos ao adicionar uma instância.",
  'gamelib.main': "Biblioteca principal",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Unidade {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Padrão",
  'gamelib.notConnected': "Disco não conectado",
  'gamelib.missingHint': {
    one: "{count} instância está neste disco. Conecte-o para jogá-la; ela volta do jeito que estava.",
    other: "{count} instâncias estão neste disco. Conecte-o para jogá-las; elas voltam do jeito que estavam."
  },
  'gamelib.space': "{free} livres de {total}",
  'gamelib.instances': { one: "{count} instância", other: "{count} instâncias" },
  'gamelib.uses': "as instâncias usam {size}",
  'gamelib.free': "{free} livres",
  'gamelib.makeDefault': "Tornar padrão",
  'gamelib.defaultSet': "As novas instâncias vão para {name} a partir de agora",
  'gamelib.add': "Adicionar uma biblioteca de jogos…",
  'gamelib.addHint': "Adicione uma pasta em outra unidade para guardar mais instâncias lá.",
  'gamelib.added': "{path} agora é uma biblioteca de jogos",
  'gamelib.addTitle': "Adicionar uma biblioteca de jogos",
  'gamelib.addSubtitle': 'Escolha uma unidade ou qualquer pasta. As instâncias que você colocar lá ficam na pasta "instances" dela.',
  'gamelib.addConfirm': "Adicionar biblioteca",
  'gamelib.addOk': "Pode usar: há {free} livres lá.",
  'gamelib.existing': {
    one: "Ela já tem {count} instância do ResinCraft: ela aparece na sua biblioteca depois de adicionada.",
    other: "Ela já tem {count} instâncias do ResinCraft: elas aparecem na sua biblioteca depois de adicionada."
  },
  'gamelib.noOtherDrives': "Todas as unidades já têm uma biblioteca de jogos. Digite uma pasta para adicionar outra.",
  'gamelib.pickTitle': "Escolha uma pasta para uma biblioteca de jogos",
  'gamelib.remove': "Remover biblioteca",
  'gamelib.removed': "{path} não é mais uma biblioteca de jogos",
  'gamelib.removeTitle': "Remover {name}?",
  'gamelib.removeHint': "O ResinCraft deixa de usar {path} para instâncias. Nada na pasta é apagado.",
  'gamelib.removeStuck': {
    one: "Ela ainda tem {count} instância. Mova-a primeiro para outra biblioteca de jogos (Instância → Configurações → Mover para outra biblioteca de jogos) e depois remova esta.",
    other: "Ela ainda tem {count} instâncias. Mova-as primeiro para outra biblioteca de jogos (Instância → Configurações → Mover para outra biblioteca de jogos) e depois remova esta."
  },
  'gamelib.forget': "Esquecer biblioteca",
  'gamelib.forgetHint': {
    one: "O disco dela não está conectado, e ela tinha {count} instância. Esquecer a biblioteca a esconde aqui; os arquivos continuam no disco em {path}, e adicionar essa pasta de novo mais tarde a traz de volta.",
    other: "O disco dela não está conectado, e ela tinha {count} instâncias. Esquecer a biblioteca as esconde aqui; os arquivos continuam no disco em {path}, e adicionar essa pasta de novo mais tarde as traz de volta."
  },
  'gamelib.installTo': "Instalar em",
  'gamelib.tooSmall': "Isto precisa de cerca de {need}, mas essa unidade tem apenas {free} livres.",
  'gamelib.choose.title': "Onde instalar?",
  'gamelib.choose.titleNamed': "Onde instalar {name}?",
  'gamelib.choose.estimate': "Ocupa cerca de {size}.",
  'gamelib.choose.install': "Instalar aqui",
  'gamelib.section': "Biblioteca de jogos",
  'gamelib.move.button': "Mover para outra biblioteca de jogos…",
  'gamelib.move.closeFirst': "Feche o jogo para movê-la.",
  'gamelib.move.title': "Mover {name}",
  'gamelib.move.subtitle':
    "Primeiro ela é copiada e verificada, depois a cópia antiga é removida. Se você cancelar, ou algo der errado, ela continua onde está agora.",
  'gamelib.move.confirm': "Mover",
  'gamelib.move.done': "{name} agora está em {library}",
  'gamelib.card.diskMissing': "Disco não conectado",
  'gamelib.card.diskMissingToast': "{name} está em um disco que não está conectado ({path}). Conecte-o para jogar.",

  'engine.gamelib.already': "{path} já é uma biblioteca de jogos.",
  'engine.gamelib.alreadyThere': "{name} já está nessa biblioteca de jogos.",
  'engine.gamelib.diskFull': "A unidade dessa biblioteca está cheia. A instância continua onde estava.",
  'engine.gamelib.inTheWay': "{path} já existe lá. Mova ou renomeie primeiro.",
  'engine.gamelib.isHome': "Essa é a pasta do próprio launcher. Escolha uma pasta em outra unidade.",
  'engine.gamelib.isMain': "Essa já é a sua biblioteca principal.",
  'engine.gamelib.libNotConnected': "O disco de {path} não está conectado. Conecte-o ou escolha outra biblioteca de jogos.",
  'engine.gamelib.mainStays': "A biblioteca principal não pode ser removida. Em vez disso, mude onde ela fica.",
  'engine.gamelib.moveFailed': "Não foi possível mover a instância ({reason}). Ela continua onde estava.",
  'engine.gamelib.moving': "Esta instância está sendo movida para outra biblioteca de jogos. Espere isso terminar.",
  'engine.gamelib.nested': "Essa pasta está dentro de outra biblioteca de jogos, ou contém uma ({path}). Escolha uma pasta separada.",
  'engine.gamelib.nestedMain': "Essa pasta está dentro da sua biblioteca principal ({path}), ou a contém. Escolha uma pasta separada.",
  'engine.gamelib.noRecycleBin': "{name} está em um disco removível, que não tem Lixeira: excluí-la lá seria permanente. Mova-a primeiro para outra biblioteca de jogos, ou apague a pasta dela você mesmo.",
  'engine.gamelib.noSpace': "Mover exige {need}, mas essa unidade tem apenas {free} livres.",
  'engine.gamelib.notConnected': "{name} está em um disco que não está conectado ({path}). Conecte-o para jogar.",
  'engine.gamelib.notEmpty': "{path} ainda tem {count} instâncias. Mova-as primeiro para outra biblioteca de jogos.",
  'engine.gamelib.serversLeft': "{path} ainda tem {count} servidores. Exclua-os primeiro.",
  'engine.gamelib.notEmptyMissing': "{path} tinha {count} instâncias, e o disco dela não está conectado. Conecte-o para movê-las, ou esqueça a biblioteca.",
  'engine.gamelib.oneAtATime': "Outra instância está sendo movida. Espere isso terminar.",
  'engine.gamelib.running': "Feche {name} primeiro: ainda está em execução.",
  'engine.gamelib.task': "Movendo {name} para {path}",
  'engine.gamelib.unknown': "Essa biblioteca de jogos não está mais em Configurações → Armazenamento.",
  'engine.gamelib.verifyFailed': "{path} não foi copiada corretamente. A instância continua onde estava.",
  'engine.storage.isLibrary': "{path} é uma das suas bibliotecas de jogos. Escolha uma pasta fora dela."
}

export default dict
