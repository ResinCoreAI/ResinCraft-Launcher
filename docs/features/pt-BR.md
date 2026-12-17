# ResinCraft Launcher: recursos

Um launcher de Minecraft moderno e amigável feito pela **Puirkle**, para Windows, macOS e Linux. Sem telemetria e sem conta ResinCraft.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

A versão entre parênteses é aquela em que cada recurso chegou. A mais recente é a 2.2.0. Recursos marcados como **beta** funcionam, mas o jeito como funcionam ainda pode mudar.

## Jogando

- **Jogar (0.1.0):** um clique. **Jogar também como** outra conta, ou rode a mesma instância duas vezes com duas contas (1.0.5). O jogo começa mais rápido, porque o seu login é mantido em dia em segundo plano (2.1.0).
- **Instâncias (0.1.0):** instalações separadas para cada versão ou modpack, cada uma com seus próprios mods, mundos, Java, memória e argumentos da JVM.
- **Mod loaders (0.1.0):** Fabric, Quilt, Forge e NeoForge, com seletor de versão do loader. Forge clássico para 1.7.10 a 1.12.2 (1.1.2), Forge até o Minecraft 1.2.5 e LiteLoader (1.2.0). OptiFine (1.0.1) e jar mods (1.2.0) também. **Legacy Fabric e Ornithe (2.2.0)** para a 1.8.9 e outras versões antigas.
- **Qualquer versão do Minecraft (0.1.0):** todos os lançamentos e snapshots, até as alphas clássicas.
- **Mods ao vivo, beta (2.2.0):** adicione, remova ou atualize mods com o jogo rodando, até dentro de um mundo aberto (Fabric, Quilt, NeoForge e Forge 1.19 ou mais novo). **Aplicar mods e voltar (2.2.0):** para mudanças que precisam de reinício, um card reinicia o jogo e volta direto para o mesmo servidor ou mundo.
- **Loja de mods dentro do jogo (2.2.0):** navegue e adicione mods por cima do jogo rodando (Windows).
- **Configurações dos mods num só lugar (2.2.0):** mude as configurações dos seus mods na página da instância, ou por cima do jogo, com chaves e campos em vez de arquivos de configuração. Cada mudança diz se vale na hora ou depois de reiniciar.
- **Resin Boost (2.2.0):** um clique adiciona um conjunto testado de mods para desempenho, visual, extras, PvP ou SkyBlock. Mods que não servem para a sua versão ou loader, ou que entrariam em conflito com o que você já tem, ficam de fora.
- **Memória automática (2.2.0):** cada instância recebe a memória que os mods dela e o seu PC pedem, com configurações mais leves em PCs mais fracos.
- **Corretor de travamentos (1.2.7):** quando o Minecraft trava, o ResinCraft lê o relatório de travamento e os logs. Ele explica em palavras simples o que deu errado e oferece uma correção com um clique. Correções: instalar um mod que está faltando, desativar o mod que travou, escolher o Java certo, dar mais memória ao jogo. Desde a 2.2.0 ele encontra mais causas, pode desfazer suas correções e pode testar os seus mods para achar o que trava. Uma **tela de travamento** aparece no lugar de uma janela preta (2.1.0).
- **Jogue com amigos por código de convite (1.5.0):** abra um mundo para LAN e o ResinCraft te dá um código para compartilhar. Os amigos entram pela **Entrada rápida**, sem servidor e sem mod. A conexão é criptografada e vai direto quando o seu roteador permite; senão, passa pelo ResinCraft Relay. Jogadores offline podem ser liberados (Minecraft 26.1 ou mais novo). Desde a 2.2.0 a criptografia é pós-quântica, e jogadores que entram num mundo em modo offline mantêm as skins.
- **Entrada rápida (1.1.0):** seus servidores recentes, e mundos de um jogador (1.2.3), um clique para entrar direto.
- **Meu primeiro mundo (2.1.0):** a primeira instalação já vem com uma instância pronta para jogar.
- **Backups automáticos dos mundos (1.4.0):** enquanto um jogo ou servidor está rodando, os mundos dele ganham backup a cada 30 minutos, guardando os 3 mais recentes de cada mundo (Configurações → Backup automático).
- **Restaurar um backup (1.4.0):** volte um mundo a partir de qualquer backup, seu ou automático, ou traga-o de volta como uma cópia. O mundo substituído vai para a Lixeira.
- **Sincronizar configurações do jogo (2.1.0):** mantenha atalhos de teclado, configurações de vídeo e de som iguais entre as suas instâncias, em grupos que você escolhe (2.1.1).
- **Multinúcleo com um clique (1.5.0):** **Desempenho multinúcleo → Configurar** numa instância ou num servidor instala os mods que servem para o loader e a versão do Minecraft dele, e pula tudo o que entraria em conflito. **Desfazer** manda esses mods para a Lixeira.
- **ZGC (1.5.0):** menos travadinhas, com Java 21 ou mais novo e 4 GB de RAM ou mais. Para todas as instâncias em Configurações, ou para uma só em **Flags de Java**.
- **RTX Remix (1.6.0):** iluminação com path tracing no Windows com uma placa de vídeo RTX, com 6 a 8 GB de memória para isso definidos automaticamente (2.2.0).
- **Horizon (1.5.0):** instâncias e servidores Horizon acompanham a build nightly mais recente ou ficam numa build só. Mods nativos são compilados uma vez e compartilham arquivos com a build base, então uma build leva segundos e algumas centenas de MB em vez de gigabytes.
- **Java (0.1.0):** encontra os Javas instalados e baixa o Eclipse Temurin quando nenhum serve. Cada jogo recebe exatamente o Java de que a versão dele precisa (1.6.1).
- **Flags do Java ajustadas (1.2.7):** os jogos iniciam com as flags G1GC do ResinCraft, para quadros mais suaves (Configurações → Java, ou por instância).
- **Mudar versão e loader (1.2.7):** troque a versão do Minecraft ou o mod loader de uma instância na aba Configurações dela, como no Prism. A etiqueta de versão na página da instância abre essa tela.
- **Mundos (0.1.0):** renomeie um mundo, faça backup, importe um mundo de um zip. Jogue um mundo direto (1.2.0). **Mova ou copie um mundo para outra instância (1.5.0).**
- **Reinstalar (1.3.0):** baixe de novo os arquivos do jogo de uma instância, ou devolva os arquivos de um modpack do jeito que o pack os tem. Pelo menu da instância ou em **Configurações → Reparar**. Os mundos ficam.
- **Discord Rich Presence (1.2.3):** nome do pack, versão, tempo de jogo, um jogador ou servidor. Botões para os amigos (1.2.6): **View modpack** (ver modpack) e **Get ResinCraft** (baixar o ResinCraft). Desde a 2.2.0 mostra o logo do ResinCraft e o nome do mundo, e conta como jogando Minecraft.
- **Uso de RAM (1.2.1):** quanta memória o launcher, cada jogo e cada servidor usam (opcionalmente no Início).

## Conteúdo e Descobrir

- **Sites (0.1.0):** mods, modpacks, pacotes de recursos e shaders do Modrinth, CurseForge, FTB, ATLauncher, Technic e releases do GitHub (0.3.1), filtrados pela versão e pelo loader da instância. Plugins pagos do BuiltByBit e de outros sites (1.6.0). Desde a 2.2.0 o Descobrir mostra os resultados de cada site assim que ele responde.
- **Instalações inteligentes (0.3.0):** escolha qualquer versão, instale vários de uma vez, dependências obrigatórias adicionadas automaticamente, e o mesmo mod vindo de dois sites é detectado. Desde a 2.2.0, o ResinCraft escolhe a versão que combina com o seu loader e com os seus outros mods, traz junto os mods obrigatórios, deixa de fora mods feitos para outro loader e oferece uma atualização do Fabric Loader quando um mod precisa. Marque vários mods, packs ou shaders e adicione todos juntos.
- **Modpacks mais rápidos (2.2.0):** modpacks instalam e atualizam mais rápido.
- **Atualizações (0.1.0):** procure e aplique atualizações (uma ou todas); atualizações de modpack e troca de versão (1.1.0). **Atualizar tudo** baixa até quatro de cada vez (1.4.1).
- **Mapas (1.5.0):** o Descobrir tem o tipo **Mundos**: baixe um mapa direto para uma instância. O registro de mods próprio do Horizon também está no Descobrir.
- **Mais filtros (2.1.0):** filtre como no Modrinth e no CurseForge, num painel **Mais filtros**.
- **Páginas de modpack (1.2.0)** com descrição, galeria, versões, changelogs e **os mods que o pack contém (1.2.5)**.
- **Publique seus próprios projetos (2.1.0):** **Descobrir → Meus projetos** publica seus mods, modpacks, pacotes de recursos e shaders no ResinCraft, onde qualquer jogador pode encontrá-los. Envie vários arquivos de uma vez, com versões e loaders lidos de cada arquivo (2.2.0). A aba **ResinCraft** lista os mods do próprio ResinCraft (2.2.0).
- **Plugins de servidor no ResinCraft (2.2.0):** publique plugins de Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord e Waterfall, com a versão e as plataformas lidas do plugin. O Descobrir tem o tipo **Plugins** com filtro de plataforma, e **Instalar** pergunta em qual dos seus servidores ele vai.
- **Encontrar servidores (1.4.0):** Descobrir → **Servidores** lista servidores hospedados com o ResinCraft e servidores que os jogadores adicionaram. Pesquise e filtre por categoria, região, idioma, modpack, suporte a Bedrock ou a perfis offline; curta e denuncie. Cada item mostra toda a faixa de versões que um servidor aceita (1.5.0).
- **Entrar com um clique (1.4.0):** **Entrar** escolhe a instância que combina, ou pergunta. **Instalar e entrar** cria uma instância com exatamente os mods do servidor e entra.
- **Uma página para cada servidor (1.4.1):** a descrição completa e o MOTD, todos os detalhes, o pack do cliente, links e um campo para pedir whitelist.
- **Pedir para entrar na whitelist (1.4.0):** **Pedir para entrar** envia um pedido assinado com a sua conta do Minecraft. Ele mostra **Aguardando o host**, **Na whitelist** ou **Pedir de novo**, e o ResinCraft te avisa (e pisca a barra de tarefas) quando o host responde (1.4.1).
- **Downloads manuais (1.0.1):** arquivos do CurseForge cujos autores bloqueiam launchers são encontrados na sua pasta Downloads ou em outras **Pastas observadas** (1.0.5, Configurações → Downloads).
- **Listas (0.4.0):** exporte os mods, pacotes de recursos ou shaders como uma lista e instale uma lista em outra instância.

## Amigos, chat e chamadas

- **Amigos e chat (2.1.0):** adicione amigos, converse a dois ou em grupos com códigos de convite, com status, perfis e apelidos. Mande imagens, arquivos de até 100 GB e mensagens de voz, com formatação e mensagens fixadas. Notificações do Windows para mensagens novas. Tudo fica numa só **Caixa de entrada**, junto com os seus e-mails.
- **Enviar para o chat (2.1.0):** compartilhe uma instância, mods, packs, capturas ou arquivos num chat. Desde a 2.2.0, escolha exatamente quais mods, packs, shaders ou mundos enviar, e links de mods no chat viram cards com **Adicionar todos a uma instância**.
- **Chamadas de voz (2.1.1):** ligue para um amigo ou um grupo, com câmeras e **Transmitir** para compartilhar a sua tela, escolhida na própria janela do launcher. Um toque de chamada, um som de mensagem e **Recusar** (2.2.0).
- **Página de amigos (2.1.1):** chats fixados, fotos de grupo e arrastar arquivos para um chat.
- **Veja o que seus amigos jogam (2.1.2):** o último jogo deles e, desde a 2.2.0, o que estão jogando agora, ao vivo: a instância, as versões, o servidor ou um jogador, e há quanto tempo. As Configurações têm a chave **Mostrar o servidor em que estou**.
- **Entrar no jogo de um amigo sem código (2.2.0):** enquanto um amigo deixa amigos entrarem, **Entrar** fica ao lado do jogo que ele está jogando, na Entrada rápida, no chat e no card de perfil dele. Convites de mundo e links de servidor no chat viram cards com **Entrar**.
- **Preparar e entrar (2.2.0):** compare os seus mods com o mundo de um amigo e ganhe uma cópia pronta da sua instância com um clique. Mods só de cliente ficam. Um mod que nenhum site tem pode vir do PC do seu amigo, depois de uma verificação.
- **Links de convite (2.2.0):** **Copiar link** dá uma página que abre o ResinCraft, ou oferece o download para quem não o tem.
- **Instâncias compartilhadas (2.2.0):** compartilhe uma instância com amigos, com papéis (dono, editor, leitor, moderador ou um seu). As mudanças chegam a todos em segundos. Links de compartilhamento com um card **Entrar** no chat e uma página no navegador, uma página para o seu servidor compartilhado com novidades e uma lista pública de instâncias, relatórios de travamento que chegam ao dono e arquivos bloqueados.
- **Sons do launcher (2.2.0):** desative cada som, ou use o seu próprio arquivo.

## Streaming e clipes

- **Chat e alertas para streamers (2.2.0):** chat da Twitch, do YouTube e do TikTok LIVE (beta) por cima do jogo, com alertas de follows, inscrições, presentes, raids e mais, e uma página para o OBS. **Mostrar na live** decide se o OBS vê o chat ou só você. O chat da Twitch funciona só com o nome do canal; **Entrar com a Twitch** adiciona pontos do canal, hype trains, enquetes, palpites, caridade e shoutouts. Cada tipo de alerta tem a sua própria chave, por plataforma.
- **Suas próprias extensões (2.2.0):** eventos da live vão para os seus próprios programas, que também podem rodar comandos no jogo se você permitir (desativado por padrão). O Resin Stream Actions e extensões de exemplo mostram como.
- **Clipes, beta (2.2.0):** uma tecla de atalho (F8) salva os últimos 15 a 120 segundos do seu jogo como MP4, só com o som do jogo. Os clipes podem se salvar sozinhos em abates, mortes e conquistas. A página **Clipes** reproduz, corta e renomeia os clipes. Windows.

## Hospedando servidores

- **Tipos de servidor (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge e NeoForge; Leaf, Arclight (mods e plugins juntos) e Bedrock Dedicated Server desde a 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite e proxies desde a 1.5.0, cada um iniciado com as flags certas para ele.
- **A partir de um modpack ou de uma instância (0.1.0):** crie um servidor a partir do Modrinth, do CurseForge (com o server pack oficial, quando existe) ou do FTB, ou a partir de uma das suas instâncias.
- **Compartilhando com amigos:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automático** para servidores novos (1.3.2): primeiro seu roteador, depois o ResinCraft Relay, depois o playit.gg
  - seu roteador (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - seu próprio domínio, com DNS automatizado no Cloudflare (0.2.0), verificado com um registro TXT (**Verificação pendente**, **Verificado**, 1.3.1)
  - bore (0.2.0)
- **Gerencie (0.1.0):** console, editor de propriedades, gerenciador de plugins e mods com atualizações (0.3.0), whitelist, ops e banimentos, ícone do servidor (1.2.5), backups. Instale mods nos seus servidores direto do Descobrir (2.1.1), e plugins do ResinCraft (2.2.0).
- **Controle remoto (1.3.0):** gerencie seus servidores de qualquer navegador ou do celular com o console web em `console.rscraft.resincore.tech`, entrando com a mesma conta do Minecraft, enquanto o ResinCraft estiver aberto ou na bandeja do sistema (Configurações → Controle remoto). Ele faz tudo o que o gerenciador de servidores faz. O gerenciador de arquivos, as configurações do Java e plugins de qualquer link precisam de uma segunda chave, **Permitir controle total**. Um botão **Console web** na página Servidores (1.3.1).
- **Jogadores do Bedrock podem entrar (0.3.1)** em servidores Java (Geyser + Floodgate).
- **Jogadores devem usar meu pack (2.2.0):** mantém os jogadores no pack do cliente do seu servidor: entrar instala ou atualiza a instância do pack antes, e a lista de servidores avisa isso.
- **Jogadores de RV (2.2.0):** uma chave **Jogadores de RV**, também no criador de servidor: servidores de mods ganham o Resin VR ou o Vivecraft, servidores de plugins a Vivecraft Spigot Extension.
- **Pedidos de whitelist (1.2.7):** os jogadores pedem para entrar, e você aceita ou recusa na aba Jogadores.
  - **Página web:** no próprio endereço do seu servidor ou no seu domínio verificado (1.3.2, com o ResinCraft Relay).
  - **Seu próprio bot do Discord:** os jogadores digitam `/whitelist`.
  - **A lista de servidores (1.4.0):** jogadores com o ResinCraft pedem em Descobrir → Servidores.
  - **Sua resposta:** aceitar coloca o jogador na whitelist; o bot avisa por mensagem direta.
  - **Proteção:** jogadores banidos são recusados; **Recusar e bloquear** impede que a pessoa peça de novo, com uma lista **Bloqueados** e **Desbloquear** para cada jogador (1.4.1).
- **Divulgue seu servidor (1.4.0):** Configurações → **Lista de servidores** coloca o servidor em Descobrir → Servidores com descrição, tags, região e idioma. Servidores que você roda em outro lugar podem ser adicionados com **Enviar um servidor**.
- **Packs do cliente (1.4.0):** publique o que os jogadores precisam para entrar. Desde a 1.4.1: o modpack do servidor (instalado do próprio site dele), cada outro mod do Modrinth ou do CurseForge e seus próprios arquivos direto do seu PC; pacotes de recursos e shaders junto; servidores de plugins e vanilla também.
- **Deixe amigos ajudarem (1.4.1):** Configurações → Controle remoto → **Pessoas que podem usar seus servidores**: dê a uma conta do Minecraft acesso de **Observador**, **Operador** ou **Gerente**, a todos os seus servidores ou aos que você escolher. Arquivos, configurações do Java e criar ou excluir servidores continuam só com você.
- **Seus outros PCs (1.4.1):** o menu de PC da aba Servidores abre os servidores dos seus outros PCs com controle remoto ativado: inicie, pare, gerencie jogadores, plugins e configurações, e crie ou importe servidores lá.
- **Sem server pack oficial? (1.2.11):** o ResinCraft monta o servidor a partir da lista de mods do próprio pack, avisa isso quando o servidor é criado e mostra um selo **Montado pelo ResinCraft**.
- **Mods só de cliente desativados só quando travam (1.2.8):** os mods de cliente continuam no servidor enquanto ele inicia bem. Se um início travar porque um mod tentou usar o cliente do jogo, esse mod é desativado (`.jar.disabled`) e o servidor inicia de novo sozinho. Um mod que outro mod precisa continua ativo.
- **Arquivos para baixar você mesmo (1.2.9):** arquivos cujos autores só permitem download pelo site deles aparecem na aba **Console** do servidor. Antes de cada início, o ResinCraft procura esses arquivos na sua pasta Downloads e nas suas instâncias do mesmo pack, e os coloca no lugar.
- **Memória pelo tamanho do pack (1.2.9):** um servidor novo com mods recebe 6 GB a partir de 80 mods e 8 GB a partir de 150 (no máximo metade da RAM do seu PC).
- **Atualizações mais rápidas (1.4.1):** **Atualizar tudo** baixa até quatro plugins ou mods de cada vez e coloca todos juntos, ou deixa na fila para o próximo reinício enquanto o servidor está rodando.
- **Multinúcleo para servidores (1.5.0):** o mesmo **Configurar** das instâncias. Servidores Paper podem, se você quiser, passar para o Folia: o mundo ganha um backup antes, e **Voltar** retorna ao software antigo.
- **Anti-cheat (1.4.0)** (antitrapaça): uma chave instala o anti-cheat Grim em servidores de plugins.
- **Anti-xray (1.3.0)** (anti-raio-x): servidores Paper, Purpur, Folia e Leaf podem esconder minérios de mods e pacotes de textura de x-ray (Configurações → Anti-xray).
- **Online agora (1.2.7):** os jogadores no seu servidor, verificados ao vivo a cada poucos segundos.
- **Reiniciar e menu "mais" (1.2.7):** Reiniciar ao lado de Parar; um menu com copiar endereço, abrir pasta, fazer backup, configurações e excluir.
- **Regenerar mundo (1.4.0):** recomece um servidor com um mundo novo; o antigo vai para a Lixeira.
- **Reinstalar (1.3.0):** instale de novo o software de um servidor ou devolva os arquivos do modpack dele. O mundo e as configurações ficam.
- **Excluir e criar na hora (1.3.0):** um servidor excluído some na hora; um servidor sendo criado aparece na lista imediatamente, com o progresso.
- **Flags do Java (0.2.0):** as flags ajustadas do ResinCraft ou as do próprio modpack (`user_jvm_args.txt`, scripts de inicialização, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** rode e gerencie servidores numa máquina Linux, com uma instalação própria.

## Servidores FreeMcHosting (beta)

Servidores de Minecraft grátis que continuam online enquanto o seu PC está desligado. Ative em **Configurações → FreeMcHosting** e depois vincule a sua conta FreeMcHosting na página Servidores.

- **Uma só lista de servidores (2.2.0):** os servidores FreeMcHosting ficam ao lado dos que estão no seu PC. **Novo servidor** pergunta onde ele vai rodar, e cada servidor tem a sua própria página.
- **Vincule pelo ResinCraft (2.2.0):** vincule a sua conta uma vez no navegador; a página te traz de volta ao ResinCraft. Crie uma conta, veja o seu saldo exato de créditos e ganhe créditos.
- **Rode os servidores (2.2.0):** iniciar, parar, reiniciar e forçar o encerramento; o console com o log e os comandos do servidor; propriedades, arquivos, jogadores e o EULA, tudo no launcher.
- **Mods e plugins (2.2.0):** instale pelo mesmo navegador dos servidores do seu PC, e remova de novo. Escolha o software e a versão quando o FreeMcHosting não diz qual um servidor usa.
- **Um endereço ResinCraft (2.2.0):** os jogadores entram em `<name>.rscraft.resincore.tech` e vão direto para o seu servidor FreeMcHosting.

## ResinCraft Relay: Loja e nomes

- **Loja (1.5.0):** uma página **Loja** na barra lateral vende complementos e pacotes do relay, cada um para uma conta Microsoft. Coloque vários no **Carrinho** e pague tudo junto. O plano anual custa o mesmo que 10 meses.
- **Formas de pagamento (1.5.0):** uma vez no cartão ou com PromptPay (o padrão, renovado com **Renovar**), renovação automática no cartão (uma assinatura até você cancelar), ou um angpao TrueMoney para 1 pessoa. Os dados do cartão vão direto para a Stripe.
- **Resin Credit (2.1.0):** uma carteira para a Loja. Mande crédito ou itens da Loja de presente para um amigo, pelo nome, e veja o seu histórico da Loja.
- **Códigos promocionais e de presente (1.5.0):** códigos promocionais dão desconto; códigos de presente adicionam uma compra a uma conta. Mude, cancele ou renove pela mesma página.
- **Prioridade dos servidores (1.5.0):** quando um complemento acaba, tudo continua funcionando por 3 dias. Depois disso, os nomes no topo da sua lista **Prioridade dos servidores** (na aba **Servidores**, uma por conta) continuam com o ResinCraft Relay; o resto fica pausado, não excluído, até você renovar.
- **Nomes de relay (1.5.0):** veja todos os nomes de relay reservados com as suas contas e peça mais. **Ir para** abre o servidor que usa um nome, mesmo em outro PC seu. Excluir um servidor libera o nome dele.
- **Caixa de entrada (2.1.0):** novidades e e-mails do ResinCraft, tickets do **Suporte ResinCraft** e sorteios de que você pode participar (2.2.0). O **ResinCraft Status** mostra se está tudo no ar.

## Instâncias

- **Duplicar (0.1.0), exportar** (Modrinth `.mrpack` ou CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) e **transformar em seu próprio modpack (1.1.0)**.
- **Copiar de outra instância (1.2.5):** mundos, shaders, pacotes de recursos e configurações do jogo; mods e as configurações deles (pasta config) desde a 1.2.6.
- **Organize:** grupos (0.2.0), sua própria ordem (0.3.1, arraste para organizar), ícones e banners (0.3.0) e cores (0.1.0). As instâncias exibem o logo do loader delas (2.0.0).
- **Bibliotecas de jogos (2.2.0):** guarde instâncias em pastas em outros discos, como no Steam: Configurações → Armazenamento, um seletor **Instalar em** e mover instâncias entre elas. Um disco que não está conectado aparece como **Disco não conectado**.
- **Selecionar várias (1.1.0):** mova, exclua, duplique ou atualize muitas instâncias de uma vez.
- **Abas (0.1.0):** Conteúdo, Mundos, Servidores, Capturas, Notas, Arquivos (gerenciador e editor de arquivos embutido, 0.2.0), Logs e Configurações.
- **Interruptores instantâneos (1.2.7):** ativar ou desativar um mod é instantâneo; a renomeação acontece em segundo plano.
- **Excluir e criar na hora (1.3.0):** uma instância excluída some na hora e vai para a Lixeira em segundo plano. Um modpack sendo instalado aparece na Biblioteca imediatamente, com o progresso no card.
- **Comandos e ambiente (1.2.0):** comandos para rodar antes de iniciar e depois que o jogo fecha, e variáveis de ambiente.

## Contas e segurança

- **Login com a Microsoft (0.1.0)**, com tokens guardados criptografados. **Perfis offline (0.1.0)** para um jogador e LAN. **Perfis Bedrock (1.0.0)** para contas Microsoft sem a Java Edition.
- **Resin Accounts (2.2.0):** para jogadores sem Minecraft. Escolha qualquer nome livre, jogue offline como num perfil offline e entre com o seu e-mail e autenticação em dois fatores.
- **Skins, capas e troca de nome (0.1.0).** Uma biblioteca de skins, skins pelo nome de um jogador e busca online (1.0.3); um visualizador de skin 3D (1.1.0).
- **Suas próprias capas (2.2.0):** desenhe uma capa no criador de capas ou a partir de uma imagem (HD também), use-a e mostre-a na sua élitra. Com o **Resin Cosmetics**, os jogadores a veem no jogo (Fabric, Quilt, Forge e NeoForge, da 1.8.9 à 26.4). Capas podem ser denunciadas.
- **Proteção contra mods com vírus (2.1.2):** depois que você instala um modpack, um mod ou um arquivo de um link, os mods dele (e as bibliotecas dentro deles) são verificados em segundo plano. Cada inicialização também é verificada: uma instância com malware não inicia. Configurações → Proteção verifica todas as instâncias, procura o fractureiser neste PC e lista os arquivos em quarentena. Desde a 2.2.0 a verificação dá menos alarmes falsos e é mais rápida. Ela lê mods e não é um antivírus completo, então mantenha a Segurança do Windows ativada.
- **Modo Seguro (2.2.0):** rode jogos numa sandbox, com uma verificação mais profunda dos mods antes (experimental, desativado por padrão, Windows).
- **Nenhum segredo dentro (2.2.0):** o launcher não guarda nenhuma chave do CurseForge nem outros segredos; eles ficam no ResinCraft Relay.

## Controles e RV

- **Controles (1.6.0):** use o launcher com um controle. **Modo tela grande (2.0.0):** o launcher em tela cheia, feito para TV, com suporte completo a controle e um teclado na tela.
- **Resin Controller (2.1.2):** o mod de controle do próprio ResinCraft; **Jogar com controle** adiciona ele a uma instância. Desde a 2.2.0 ele não precisa de bibliotecas extras, e controles conectados são encontrados sozinhos.
- **Jogue em RV (2.2.0):** **Modo RV** numa instância adiciona o Resin VR, um mod de RV por instância. Mods que precisam do Vivecraft funcionam com ele.

## Vindo de outro launcher

- **Importar (1.0.5):** instâncias do Prism Launcher, MultiMC, do app do Modrinth, do app do CurseForge, ATLauncher, GDLauncher e do Minecraft Launcher oficial, com seus mods, mundos, packs e configurações, de qualquer unidade (2.1.0). Servidores também podem ser importados.
- **Mudar para outro PC (1.1.1):** Configurações → Mudar para outro PC salva tudo em um único arquivo `.resincraft`; abra-o no PC novo.

## Bedrock Edition (Windows)

- **Página do Bedrock (0.3.1):** instale (1.0.0), atualize e repare (1.2.0), abra e desinstale (1.2.3) o Minecraft for Windows e o Minecraft Preview (os mundos ganham um backup antes).

## O app

- **Windows (0.1.0), macOS** (Apple Silicon e Intel) **e Linux** (x64 e ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Desde a 2.2.0: **Windows on ARM**, um **`.rpm`** para Fedora e openSUSE, e pacotes Flatpak, AUR, COPR e winget.
- **Um visual novo (2.0.0):** um cabeçalho mais limpo, um Início guiado por imagens e cards de instância com a imagem em primeiro lugar, redesenhados de novo na 2.2.0 como um design escuro e plano, com um cabeçalho como o deste site e uma boas-vindas na primeira abertura. O **Layout clássico (2.1.0)** mantém a barra lateral da 1.6. Uma configuração de **Tamanho da interface** (2.1.0), e um menu de Configurações que rola sozinho (2.2.0).
- **Temas:** Escuro, Claro e Sistema (0.1.0); Obsidiana, Ardósia, Cerejeira, Nether e O End (1.3.0). **Criar tema (1.3.0):** seu próprio tema, com **Ajuste fino** para qualquer cor (seletores de cor) e CSS para partes do app (1.3.2). Neve em dezembro e um tema de Natal de 20 a 31 de dezembro (2.1.1).
- **Compartilhar temas (1.3.2):** **Exportar** um arquivo `.rctheme`, com a imagem e o CSS dele; **Importar tema**, ou clique duas vezes no arquivo (1.4.0).
- **CSS personalizado (1.3.0):** seu próprio CSS sobre qualquer tema, começando pelas cores atuais, com um guia embutido das cores, das partes do app e exemplos prontos.
- E uma surpresa escondida (1.3.0). Tente o código Konami.
- **16 idiomas (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Atualizações (0.3.0):** verificadas automaticamente. Um botão **Atualizar** na barra de título (1.2.7). Atualizações Estáveis ou Beta, e o seu canal fica como está (2.1.0). Desde a 2.2.0 uma atualização termina mesmo quando o launcher antigo demora para fechar.
  - **Fechar e atualizar**, quando há jogos ou servidores rodando (1.2.7).
  - **Atualizar em silêncio** em segundo plano (1.2.7).
- **Continuar na bandeja do sistema (1.2.7):** fechar a janela mantém os servidores, o bot do Discord, o controle remoto e os downloads funcionando. Ativado por padrão desde a 2.2.0, com os seus jogos recentes no menu da bandeja.
- **Instaladores para Windows:** o `.exe` (0.1.0), um `.msi` para instalações gerenciadas (1.2.10) e o **ResinCraft Setup (1.3.0)**: um instalador pequeno que sempre instala a versão mais recente, por um link que nunca muda.
- **Gerenciador de armazenamento (1.1.0):** guarde instâncias em outro disco. **Mover instâncias** para lá, ou **Usar sem mover** (1.4.1).
- **Reinstalar o ResinCraft (1.3.0):** Configurações → Atualizações instala o app de novo por cima dele mesmo, para repará-lo. Instâncias, contas e configurações ficam.
- **Redefinir configurações** e **Desinstalar o ResinCraft (1.4.0)** em Configurações.
- **Mais leve e mais estável (1.5.0):** o launcher e os servidores usam menos RAM, e os servidores iniciam mais rápido. Os downloads continuam de onde uma conexão caída parou, e um arquivo com checksum errado para depois de 3 tentativas. Desde a 2.0.0 o launcher usa cerca de 40 a 70 MB quando está em primeiro plano.
- **Janela HTTPS (1.5.0):** a janela do launcher usa HTTPS, que os pagamentos com cartão exigem. Configurações, grupos e atualizações ocultas são levados junto na primeira vez que ele inicia.
