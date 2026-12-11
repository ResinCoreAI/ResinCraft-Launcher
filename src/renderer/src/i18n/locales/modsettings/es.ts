// Spanish. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Ajustes de mods',
  'modSettings.modsTab': 'Mods',
  'modSettings.loading': 'Buscando archivos de configuración…',
  'modSettings.search': 'Buscar mods',
  'modSettings.searchSettings': 'Buscar ajustes',
  'modSettings.files': { one: '{count} archivo', other: '{count} archivos' },
  'modSettings.off': 'Desactivado',
  'modSettings.other': 'Otros archivos de configuración',
  'modSettings.noMods': 'Ningún mod coincide con «{query}».',
  'modSettings.none.title': 'Aún no hay archivos de configuración',
  'modSettings.none.body': 'Los mods crean sus archivos de configuración la primera vez que el juego se inicia con ellos. Juega una vez y vuelve aquí.',
  'modSettings.pick': 'Elige un mod para ver sus ajustes.',

  'modSettings.appliesNow': 'Se aplica al instante',
  'modSettings.appliesNow.hint': 'Este mod recarga sus ajustes mientras el juego está abierto, así que los cambios funcionan en cuanto guardas.',
  'modSettings.appliesRestart': 'Se aplica al reiniciar',
  'modSettings.appliesRestart.hint': 'El juego lee estos ajustes al iniciarse. Guarda y luego reinicia el juego para usarlos.',
  'modSettings.restart': 'Reiniciar juego',
  'modSettings.restart.hint': 'Guarda tus cambios, reinicia el juego y te devuelve a tu mundo o servidor.',

  'modSettings.view.form': 'Ajustes',
  'modSettings.view.raw': 'Texto plano',
  'modSettings.file': 'Archivo de configuración',
  'modSettings.revert': 'Deshacer cambios',
  'modSettings.saved': '{name} guardado',
  'modSettings.savedRestart': '{name} guardado. Se aplicará cuando el juego se reinicie.',
  'modSettings.general': 'General',
  'modSettings.noForm': 'Este archivo no tiene ajustes que el formulario pueda mostrar. Edítalo como texto plano.',
  'modSettings.parseError': 'No se pudo leer este archivo como {format}, así que se abre como texto plano: {error}',
  'modSettings.rawOnly': 'Editar como texto plano',
  'modSettings.noMatch': 'Ningún ajuste coincide con «{query}».',
  'modSettings.list.add': 'Añadir',
  'modSettings.list.remove': 'Quitar {item}',
  'modSettings.list.empty': 'La lista está vacía.',
  'modSettings.number.invalid': 'Escribe un número',
  'modSettings.number.range': 'De {min} a {max}',
  'modSettings.number.min': 'Como mínimo {min}',
  'modSettings.number.max': 'Como máximo {max}',

  'modSettings.disk.changed': 'Este archivo cambió en el disco mientras lo editabas (puede que el juego lo haya guardado).',
  'modSettings.disk.reload': 'Cargar la nueva versión',
  'modSettings.disk.keep': 'Conservar mis cambios',
  'modSettings.disk.reloaded': '{name} cambió en el disco y se volvió a cargar.',
  'modSettings.tooLarge': 'Este archivo es demasiado grande para editarlo aquí ({size}). Ábrelo en la pestaña Archivos.',
  'modSettings.binary': 'Este archivo no es texto, así que no se puede editar aquí.',
  'modSettings.missing': 'Este archivo ya no está. Puede que el mod lo haya movido o borrado.'
}

export default dict
