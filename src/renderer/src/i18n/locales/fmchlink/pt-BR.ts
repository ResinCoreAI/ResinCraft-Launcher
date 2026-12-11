// Brazilian Portuguese. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "O FreeMcHosting ainda não está disponível no ResinCraft Relay.",
  "servers.fmch.signInRelay": "Entre com uma conta Microsoft ou uma Conta Resin em Contas para usar o FreeMcHosting.",
  "servers.fmch.linkWaiting": "Aprove a vinculação na página do FreeMcHosting no seu navegador. Esta janela se atualiza sozinha quando você terminar.",
  "servers.fmch.error.pending": "Aguardando você aprovar a vinculação no FreeMcHosting.",
  "servers.fmch.error.linkExpired": "A vinculação demorou demais ou expirou. Feche isto e tente de novo.",
  "servers.fmch.error.linkCancelled": "A vinculação foi cancelada no FreeMcHosting.",
  "servers.fmch.error.unavailable": "O FreeMcHosting ainda não está disponível no ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Entre com uma conta Microsoft ou uma Conta Resin para usar o FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Os jogadores vinculam a conta do FreeMcHosting no launcher e controlam seus servidores do FreeMcHosting pelo relay, que guarda os tokens do FreeMcHosting deles e a chave de parceiro.",
  "servers.admin.fmch.notSetUp": "A vinculação está desligada: defina {keys} em [fmch] no relay.toml.",
  "servers.admin.fmch.noPartner": "Criar contas para jogadores Microsoft fica desligado até [fmch] api_key e api_base serem definidos.",
  "servers.admin.fmch.callback": "O FreeMcHosting manda o navegador dos jogadores de volta para {url}.",
  "servers.admin.fmch.linked": "Contas vinculadas",
  "servers.admin.fmch.calls": "Chamadas ao FreeMcHosting hoje (UTC)",
  "servers.admin.fmch.errors": "Erros recentes",
  "servers.admin.fmch.players": "Jogadores vinculados",
  "servers.admin.fmch.col.fmch": "Conta FMCH",
  "servers.admin.fmch.col.linked": "Vinculada",
  "servers.admin.fmch.col.last": "Último uso",
  "servers.admin.fmch.unlink": "Desvincular",
  "servers.admin.fmch.unlinkTitle": "Desvincular {name}?",
  "servers.admin.fmch.unlinkBody": "A conta do FreeMcHosting {account} dele é desvinculada: o relay revoga e esquece o token. Ele pode vincular de novo no launcher.",
  "servers.admin.fmch.unlinked": "{name} desvinculado",
  "servers.admin.fmch.empty": "Ninguém vinculou o FreeMcHosting ainda.",
  "servers.admin.fmch.noErrors": "Nenhum erro.",
}
export default dict
