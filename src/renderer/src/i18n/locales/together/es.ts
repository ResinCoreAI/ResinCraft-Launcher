// Spanish. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Despertar al entrar',
  'together.wake.hint':
    'Mientras el servidor duerme, los jugadores que entran por {address} lo inician. Quienes entran desde ResinCraft pasan en cuanto está listo; a los demás se les pide que vuelvan a entrar en un minuto más o menos. Cada inicio gasta tus créditos de FreeMcHosting.',
  'together.wake.credits': 'Tienes {credits} créditos.',
  'together.wake.off': 'No',
  'together.wake.friends': 'Amigos y whitelist',
  'together.wake.anyone': 'Cualquiera',
  'together.wake.set.off': 'Ahora nadie puede despertar {address} al entrar',
  'together.wake.set.friends': 'Ahora tus amigos y los jugadores de la whitelist pueden despertar {address} al entrar',
  'together.wake.set.anyone': 'Ahora cualquiera puede despertar {address} al entrar',

  'together.host.button': 'Alojar',
  'together.host.buttonHint': 'Aloja esta instancia como servidor, en este PC o en FreeMcHosting',
  'together.host.create': 'Crear y subir',
  'together.host.fmchHint':
    'Los mods y configuraciones de {name} se suben en cuanto se crea el servidor. Los mods que solo funcionan en la ventana del juego se quedan fuera.',
  'together.host.fmchNo':
    'FreeMcHosting solo puede ejecutar servidores vanilla y Fabric creados a partir de una instancia. Aloja {name} en este PC.',
  'together.host.onPc': 'En este PC',
  'together.host.uploaded': 'Los archivos ya están en {name}',
  'together.host.failed': 'No se pudieron subir los archivos a {name}: {error}',
  'together.host.ready': '{name} está listo',
  'together.host.openServer': 'Abrir el servidor',
  'together.host.sendTitle': 'Envía la instancia a tus amigos',
  'together.host.sendHint':
    'Envíala por el chat: llega a su biblioteca con los mismos mods, así pueden entrar enseguida.',
  'together.host.send': 'Enviar {name}',
  'together.host.addressTitle': 'Dales la dirección',
  'together.host.addressFmch':
    'Elige una dirección de ResinCraft en la página del servidor. Tus amigos entran con ella, y entrar inicia el servidor si está dormido.',
  'together.host.addressPc': 'Inicia el servidor: su página muestra la dirección con la que entran tus amigos.',
  'together.sync.from': 'Creado a partir de',
  'together.sync.hint':
    'Sincronizar vuelve a subir los mods y configuraciones de la instancia, y quita los mods que ya no tiene. Reinicia el servidor para usarlos.',
  'together.sync.button': 'Sincronizar',
  'together.sync.done': '{name} está sincronizado con su instancia',
  'together.host.droppedHint': 'Solo funcionan en la ventana del juego. Tus amigos los conservan en la instancia que envías.',

  'engine.fmch.wake.title': 'Iniciando {address}',
  'engine.fmch.wake.knocking': 'Pidiendo al servidor que se inicie…',
  'engine.fmch.wake.starting': 'El servidor se está iniciando… {secs} s',
  'engine.fmch.wake.said': 'El servidor no se inició: {reason}',
  'engine.fmch.host.title': 'Alojando {name} en FreeMcHosting',
  'engine.fmch.host.building': 'Preparando los archivos del servidor…',
  'engine.fmch.software.title': 'Cambiando {name} a {software} {version}',
  'engine.fmch.software.getting': 'Obteniendo {software} {version}…',
  'engine.fmch.software.stopping': 'Deteniendo el servidor…',
  'engine.fmch.software.starting': 'Iniciando el servidor…',
  'engine.fmch.software.unsupported': 'El launcher no puede poner {software} en un servidor de FreeMcHosting.',
  'engine.fmch.host.uploading': 'Subiendo {file}',
  'engine.fmch.host.tooBig': '{file} es demasiado grande para subirlo a FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting solo puede ejecutar servidores vanilla y Fabric creados a partir de una instancia. Aloja esta instancia de {loader} en este PC.',
  'engine.fmch.wake.notStarted':
    'El servidor no se inició. Puede que su dueño no te deje despertarlo o que se haya quedado sin créditos de FreeMcHosting.'
}

export default dict
