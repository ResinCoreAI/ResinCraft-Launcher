// Brazilian Portuguese. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Acordar ao entrar',
  'together.wake.hint':
    'Enquanto o servidor está dormindo, os jogadores que entram por {address} o ligam. Quem entra pelo ResinCraft entra assim que ele estiver no ar; os outros são avisados para entrar de novo em mais ou menos um minuto. Cada vez que ele liga, usa seus créditos do FreeMcHosting.',
  'together.wake.credits': 'Você tem {credits} créditos.',
  'together.wake.off': 'Desligado',
  'together.wake.friends': 'Amigos e whitelist',
  'together.wake.anyone': 'Qualquer um',
  'together.wake.set.off': 'Agora ninguém pode acordar {address} ao entrar',
  'together.wake.set.friends': 'Agora seus amigos e os jogadores da whitelist podem acordar {address} ao entrar',
  'together.wake.set.anyone': 'Agora qualquer um pode acordar {address} ao entrar',

  'together.host.button': 'Hospedar',
  'together.host.buttonHint': 'Hospede esta instância como servidor, neste PC ou no FreeMcHosting',
  'together.host.create': 'Criar e enviar',
  'together.host.fmchHint':
    'Os mods e configurações de {name} são enviados assim que o servidor é criado. Mods que só rodam na janela do jogo ficam de fora.',
  'together.host.fmchNo':
    'O FreeMcHosting só roda servidores vanilla e Fabric criados a partir de uma instância. Hospede {name} neste PC.',
  'together.host.onPc': 'Neste PC',
  'together.host.uploaded': 'Os arquivos já estão em {name}',
  'together.host.failed': 'Não foi possível enviar os arquivos para {name}: {error}',
  'together.host.ready': '{name} está pronto',
  'together.host.openServer': 'Abrir o servidor',
  'together.host.sendTitle': 'Envie a instância para os amigos',
  'together.host.sendHint':
    'Envie pelo chat: ela vai para a Biblioteca deles com os mesmos mods, então eles podem entrar na hora.',
  'together.host.send': 'Enviar {name}',
  'together.host.addressTitle': 'Passe o endereço para eles',
  'together.host.addressFmch':
    'Escolha um endereço do ResinCraft na página do servidor. Os amigos entram com ele, e entrar liga o servidor se ele estiver dormindo.',
  'together.host.addressPc': 'Ligue o servidor: a página dele mostra o endereço que os amigos usam para entrar.',
  'together.sync.from': 'Criado a partir de',
  'together.sync.hint':
    'Sincronizar envia de novo os mods e configurações da instância e tira os mods que ela não tem mais. Reinicie o servidor para usá-los.',
  'together.sync.button': 'Sincronizar',
  'together.sync.done': '{name} está sincronizado com a instância',
  'together.host.droppedHint': 'Eles só rodam na janela do jogo. Os amigos continuam com eles na instância que você envia.',

  'engine.fmch.wake.title': 'Ligando {address}',
  'engine.fmch.wake.knocking': 'Pedindo para o servidor ligar…',
  'engine.fmch.wake.starting': 'O servidor está ligando… {secs} s',
  'engine.fmch.wake.said': 'O servidor não ligou: {reason}',
  'engine.fmch.host.title': 'Hospedando {name} no FreeMcHosting',
  'engine.fmch.host.building': 'Montando os arquivos do servidor…',
  'engine.fmch.software.title': 'Trocando {name} para {software} {version}',
  'engine.fmch.software.getting': 'Baixando {software} {version}…',
  'engine.fmch.software.stopping': 'Parando o servidor…',
  'engine.fmch.software.starting': 'Ligando o servidor…',
  'engine.fmch.software.unsupported': 'O launcher não consegue colocar {software} em um servidor do FreeMcHosting.',
  'engine.fmch.host.uploading': 'Enviando {file}',
  'engine.fmch.host.tooBig': '{file} é grande demais para enviar ao FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'O FreeMcHosting só roda servidores vanilla e Fabric criados a partir de uma instância. Hospede esta instância {loader} neste PC.',
  'engine.fmch.wake.notStarted':
    'O servidor não ligou. Talvez o dono não deixe você acordá-lo, ou ele ficou sem créditos do FreeMcHosting.'
}

export default dict
