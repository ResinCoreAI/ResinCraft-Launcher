// Brazilian Portuguese. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Configurações dos mods',
  'modSettings.modsTab': 'Mods',
  'modSettings.loading': 'Procurando arquivos de configuração…',
  'modSettings.search': 'Pesquisar mods',
  'modSettings.searchSettings': 'Pesquisar configurações',
  'modSettings.files': { one: '{count} arquivo', other: '{count} arquivos' },
  'modSettings.off': 'Desativado',
  'modSettings.other': 'Outros arquivos de configuração',
  'modSettings.noMods': 'Nenhum mod corresponde a “{query}”.',
  'modSettings.none.title': 'Ainda não há arquivos de configuração',
  'modSettings.none.body': 'Os mods criam seus arquivos de configuração na primeira vez que o jogo é aberto com eles. Jogue uma vez e depois volte aqui.',
  'modSettings.pick': 'Escolha um mod para ver as configurações dele.',

  'modSettings.appliesNow': 'Vale na hora',
  'modSettings.appliesNow.hint': 'Este mod recarrega as configurações com o jogo aberto, então a mudança vale assim que você salvar.',
  'modSettings.appliesRestart': 'Vale após reiniciar',
  'modSettings.appliesRestart.hint': 'O jogo lê essas configurações ao iniciar. Salve e depois reinicie o jogo para usá-las.',
  'modSettings.restart': 'Reiniciar jogo',
  'modSettings.restart.hint': 'Salva suas alterações, reinicia o jogo e leva você de volta ao seu mundo ou servidor.',

  'modSettings.view.form': 'Configurações',
  'modSettings.view.raw': 'Texto puro',
  'modSettings.file': 'Arquivo de configuração',
  'modSettings.revert': 'Desfazer alterações',
  'modSettings.saved': '{name} salvo',
  'modSettings.savedRestart': '{name} salvo. As alterações valem quando o jogo reiniciar.',
  'modSettings.general': 'Geral',
  'modSettings.noForm': 'Este arquivo não tem configurações que o formulário consiga mostrar. Edite-o como texto puro.',
  'modSettings.parseError': 'Não foi possível ler este arquivo como {format}, então ele abre como texto puro: {error}',
  'modSettings.rawOnly': 'Editar como texto puro',
  'modSettings.noMatch': 'Nenhuma configuração corresponde a “{query}”.',
  'modSettings.list.add': 'Adicionar',
  'modSettings.list.remove': 'Remover {item}',
  'modSettings.list.empty': 'A lista está vazia.',
  'modSettings.number.invalid': 'Digite um número',
  'modSettings.number.range': 'De {min} a {max}',
  'modSettings.number.min': 'No mínimo {min}',
  'modSettings.number.max': 'No máximo {max}',

  'modSettings.disk.changed': 'Este arquivo mudou no disco enquanto você o editava (o jogo pode tê-lo salvado).',
  'modSettings.disk.reload': 'Carregar a nova versão',
  'modSettings.disk.keep': 'Manter minhas alterações',
  'modSettings.disk.reloaded': '{name} mudou no disco e foi carregado de novo.',
  'modSettings.tooLarge': 'Este arquivo é grande demais para editar aqui ({size}). Abra-o na aba Arquivos.',
  'modSettings.binary': 'Este arquivo não é texto, então não pode ser editado aqui.',
  'modSettings.missing': 'Este arquivo sumiu. O mod pode tê-lo movido ou excluído.'
}

export default dict
