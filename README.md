# Up Top Brasil — sistema próprio (grátis, sem domínio)

Passageiro, Motorista e Food no **mesmo servidor**, prontos para hospedagem gratuita. Tela inicial pergunta “Você quer logar em qual serviço?” (Passageiro/Motorista/Food), depois login central por perfil; informações internas só após logar. Gestão oculta. Apresentação pública “Up Top Brasil”, logo oficial, sem expor proprietário nem IA.

## Links (quando estiver hospedado)
- Passageiro: `/passageiro`
- Motorista: `/motorista`
- Gestão oculta: na tela de login do Motorista, tocar 5 vezes no logo; primeiro cadastro login+senha mínimo 8 e já entra; código de proteção mínimo 6 para alterar tarifas/cashback. `/gestao` abre a tela inicial, sem expor a Gestão.
- Food: `/food` (só “Food”)

Local: `npm start` → http://localhost:3000/passageiro · /motorista · /gestao

## Regras incluídas
- Tarifas corridas: Moto R$ 9,90/2 km depois R$ 2,50/km · Economic R$ 11,99/2 km depois R$ 3,20/km · Executive R$ 14,90/2 km depois R$ 3,80/km · Viagem R$ 60,00/15 km depois R$ 4,00/km.
- Food com taxa fixa de entrega em todo o perímetro urbano, sem adicional por km: moto R$ 12,00 · econômico/utilitário R$ 15,00 · executivo R$ 18,00, taxa embutida e repassada ao entregador. Mesmo cadastro/matrícula única passageiro/cliente/motorista/entregador/restaurante; catálogo digital editável (nome/preço), pagamento Pix/cartão/dinheiro na entrega, extrato com comida/desconto/taxa/total/pagamento e matrículas. Compra de comida a partir de R$ 49,90 gera 15% de desconto do restaurante para a próxima compra no mesmo restaurante, sem acumular e sem afetar o entregador. Entregador por GPS aceita/rejeita (rejeitar passa ao próximo), chat do pedido, Gestão aprova restaurantes/motoristas, divisão Food: plataforma só 5% da comida, restaurante 95% líquido, taxa de entrega separada ao entregador.
- Pix corrida: motorista cadastra chave Pix/banco/nome da conta (sem senha do banco); ao finalizar, servidor gera QR Code + copia e cola com valor final e descrição, sincroniza no chat passageiro/motorista, passageiro copia e cola no banco dele, motorista confirma recebimento, Gestão registra pagamento/divisão 83/5/10/2.
- Passageiro progressivo: logo depois do mapa, área de destino destacada — nome **“📍 Destino”** em azul claro e pergunta **“Para onde vai?”** em amarelo acima do campo, com **“Digite seu destino”** dentro do campo; em seguida a faixa Food “Peça sua comida aqui” visível e a tirinha de pontos comerciais. Informações só conforme avança: explicação da chamada, motoristas online, horário do servidor, categorias e valores só aparecem depois de escolher o destino; “Agendar viagem” fica recolhido e abre ao tocar. Sem informações aleatórias na tela inicial do passageiro.
- Cashback do passageiro: na área do passageiro aparece só “Você tem direito a 5% de cashback ao finalizar sua corrida.” Motorista não recebe informativo de cashback. Saldo, gerado/usado, percentual e descrição completa ficam só na Gestão do administrador geral (Gestor/Cidade não recebe esses detalhes no painel/API). Regra interna: 5% gerado ao finalizar, sem acumular, abatido na corrida seguinte; pontos 1/km acumulam.
- Divisão: motorista 83% · fundo de garantia do motorista 5% · empresa/plataforma 10% · jurídico da cidade 2% = 100%.
- **Controles do mapa e chamada em fase de teste (30/12/2026)**: nos mapas do **passageiro e do motorista**, os botões **zoom +/−** e **localização/GPS** são **transparentes, só com contorno/símbolo preto e sem fundo azul** (halo claro fino apenas para continuar legível no mapa noturno, satélite e 3D). **+ aproxima, − afasta** e o botão de localização **recentraliza onde a pessoa está**. A área **buscar cidade/disponibilidade saiu da tela do passageiro** (código salvo/oculto, sem mostrar nem após o destino). Na **fase de teste**, o botão **“Confirmar e chamar motorista” fica liberado mesmo sem motorista perto**: mantendo **GPS, destino e categoria**, o passageiro confirma e a chamada fica **buscando/aguardando** nas rodadas 15/20 km, sem a disponibilidade bloquear.
- **Mapa claro de dia e modo noturno automático conforme a noite declarada pela localização**: com GPS ligado, o pôr do sol e o nascer do sol são **calculados no aparelho pelas coordenadas GPS** (posição do Sol, aproximação NOAA, sem API paga e sem chave; noturno quando o Sol está abaixo de −0,833°), usando tiles OpenStreetMap sem chave de dia e de noite (à noite o mapa é escurecido no próprio aparelho, sem fonte que exija chave), com crédito © OpenStreetMap contributors. **Sem GPS**, o fallback é o horário local (noturno das **18h às 6h**). Vale só no modo **Mapa**: escolha manual **Satélite/3D** é respeitada e não é escurecida. Com o aplicativo aberto, a virada claro/noturno acontece sozinha ao cruzar o pôr/nascer do sol da localização (conferência a cada minuto). Selinho **“📍 Destino”** no mapa e placeholder **“Digite seu destino”** dentro do campo digitável permanecem.
- Passageiro sem texto informativo de origem/GPS obrigatório na tela: logo abaixo do destino fica só a opçãozinha **“◎ Ligar localização”**. Ao entrar na tela do passageiro a localização já é puxada; ao tocar no botão, a chamada sai direto do toque para o celular mostrar na hora a **permissão do sistema** (permitir ou não a localização do aplicativo), sem espera antes. Se a primeira tentativa demorar/falhar, há **nova tentativa** automática; depois de ligada, mostra “Localização ligada”, centraliza o mapa no marcador do passageiro e acompanha a posição com `watchPosition`. Ao voltar para a tela (trocar de aplicativo, voltar das configurações ou reabrir), a localização é repuxada se estiver velha/ausente. Se a permissão estiver negada, o botão vira **“◎ Permitir localização”** e tocar nele pede a permissão de novo direto ao sistema, na própria tela, sem mandar para as configurações do celular. A regra de GPS no servidor/chamada continua valendo. Cashback de 5% e a faixa Up Food “Peça sua comida aqui” permanecem na tela do passageiro. Chamada ao motorista livre mais próximo, rejeitar passa ao próximo, chat após aceite, links Waze (motorista) e Google Maps (passageiro), avaliação 1–5.
- Passageiro/cliente Food: sem senha e sem e-mail; primeiro cadastro com nome completo + CPF + celular, retorno só com CPF ou celular, matrícula única e aparelho reconhecido continua logado (token salvo no aparelho); motorista/entregador login criterioso matrícula + telefone + senha; restaurante matrícula + senha; Gestão oculta com senha mínimo 8 e código de proteção mínimo 6. Nenhuma senha real neste pacote — o primeiro cadastro da Gestão é feito pelo proprietário na tela `/gestao`.
- Veículo/motorista: carro **até 20 anos**, em **boas condições**, seguro e ar-condicionado (**etiqueta de revisão opcional**). **Fase inicial dos primeiros motoristas (ligada, configurável na Gestão 0001):** cadastro/aprovação **só com fotos/PDF dos documentos** do motorista e do veículo, mantendo e-mail/telefone, dados e declarações; **vídeo 360° e fotos do carro continuam disponíveis, mas opcionais** (se enviar e placa/cor divergirem, vira pendência). Ao desligar a fase na Gestão, novos motoristas voltam ao **vídeo 360° obrigatório** com placa/cor conferindo; quem entrou na fase inicial continua aprovado sem vídeo. Sem leitura dos documentos, placa/cor divergente ou outra pendência, fica pendente para a Gestão.

## Banco
SQLite (`uptop.db`, via `node:sqlite`) como motor local + **Postgres externo gratuito via `DATABASE_URL`** para persistência real (ver seção abaixo). Espelho Postgres em `schema-postgres.sql`.

## Publicar grátis (precisa da conta do proprietário)
1. Criar conta gratuita no **Render** (render.com) com o e-mail do proprietário — ele digita e-mail/senha ou entra com Google/GitHub na tela oficial; nunca passar senha na conversa.
2. No Render: **New → Web Service** (ou Blueprint usando `render.yaml` deste pacote), conectar o repositório/pacote, plano **Free**, start `npm start`.
3. O Render gera o link público tipo `https://up-top-brasil.onrender.com` — aí os três links são `/passageiro`, `/motorista` e `/gestao` nesse endereço, sem conta Muse.
4. Limites do grátis: servidor dorme após ~15 min sem uso (demora ~1 min para acordar) e o banco SQLite em `/tmp` não é permanente — serve para teste com pessoas reais; para operação diária, migrar para Postgres (Supabase Free) e servidor sempre ligado, conforme o plano de hospedagem.
5. Primeiro acesso da Gestão: abrir `/motorista`, tocar 5 vezes no logo na tela de login do motorista, fazer o primeiro cadastro (login `gestao`, senha mínimo 8, código de proteção mínimo 6), aprovar motoristas/restaurantes no painel.

## Testes
`npm test` — ponta a ponta local: tela inicial Passageiro/Motorista/Food, Sou motorista, GPS nome/status, rotas, Gestão oculta/primeiro cadastro/login, tarifas corridas 2 km e Food fixo, matrícula única, motorista matrícula+telefone+senha, restaurante matrícula+senha, catálogo editável, passageiro/cliente Food sem senha, cadastro nome+CPF+celular e retorno CPF ou celular, motorista mais próximo, rejeitar→próximo, chat, QR Pix + divisão/cashback/pontos, Food Pix/dinheiro/extrato, 15% a partir de R$ 49,90 aplicado na próxima compra, entregador rejeitar→próximo, código de proteção. Todos passando em 28/12/2026.

## Atualização 30/12/2026 — documentos, mapa real e Food
- Motorista: leitor de foto/PDF da CNH e do documento do carro com **OCR forte e gratuito no navegador** (Tesseract.js `por+eng` + pdf.js via CDN, leitura no aparelho, sem enviar documento a terceiros e sem chave). **Foto nítida não pede outra foto**: antes de desistir, o aparelho respeita a orientação da foto (EXIF), **recorta** no documento, **endireita** (deskew), **amplia** para ~2600px, ajusta **contraste/brilho/nitidez** e gera variantes em **escala de cinza, limiar adaptativo (sombra/reflexo), Otsu, invertida e giradas 90°/180°/270°**, rodando **várias passadas de OCR** com configurações diferentes (PSM 6/4/11) e **combinando os campos por votação ponderada pela confiança**, com correção de confusões típicas (O↔0, S↔5, I↔1) e validação de **CPF (dígito verificador), nº/validade da CNH, placa (antiga/Mercosul), ano e cor**. Preenche nome, CPF, nº/categoria/validade/EAR da CNH, placa, ano, cor e modelo; motorista confere/corrige. **Só pede nova foto se, depois de todas as tentativas, o documento estiver realmente ilegível**; leitura parcial preenche o que deu e pede só completar manualmente. PDF escaneado é renderizado grande (~300 dpi) e lido pelo mesmo pipeline; placa do vídeo 360°/fotos opcionais usa variantes reforçadas com votação entre imagens. Cadastro tem confirmação de **carro em boas condições** e campo opcional de **etiqueta de revisão em dia**; carro até **20 anos** + seguro + ar-condicionado + documentos lidos/válidos (etiqueta de revisão opcional) = **confirmação automática** na **fase inicial só documentos** (vídeo/fotos do carro opcionais, configurável na Gestão); fora da fase inicial, exige também **vídeo 360° com placa e cor conferindo com o documento**; divergência de placa/cor vira pendência na Gestão. Sem INSS/antecedentes.
- Mapa real OpenStreetMap (tiles gratuitos, todo o Brasil) centrado no GPS, zoom +/-, ponto azul do usuário e pinos clicáveis de pontos comerciais ao redor (Overpass: restaurantes, mercados, farmácias, postos, bancos, lojas etc.), com filtros e lista; tocar usa como destino. Busca de destino Nominatim vale para todo o Brasil. Limite: dados completos Google Maps/Waze exigem chave/termos e podem cobrar; OSM traz cadastros abertos.
- Food: destaque visual próprio, busca de restaurante/comida, regras mantidas (taxa fixa, 15% a partir de R$ 49,90 na próxima compra).
- Central de Atendimento discreta: só a faixa “Central de Atendimento” (sem número exibido na tela); tocar abre Ligar/WhatsApp, para dúvidas/problema no sistema. A chamada da corrida é pelo aplicativo, que aciona o motorista livre mais próximo do passageiro (motorista ocupado em corrida/entrega não entra na fila; rejeitar passa ao próximo livre).

## Atualização 30/12/2026 — sincronia passageiro/motorista e destino primeiro
- Passageiro e motorista no **mesmo servidor**, com **horário do servidor em America/Sao_Paulo (Brasília)** exibido nas duas áreas e timestamps (`server_time`/`server_time_br`, `created_at_br`) gerados pelo servidor — o relógio do celular não manda na fila.
- Motorista escolhe **🟢 Ficar online (GPS)** ou **🔴 Ficar offline**; a área dele mostra selo grande Online/Offline (e aviso quando online mas em corrida/GPS desatualizado), desde quando está online/offline e última sincronização. Heartbeat de GPS a cada 20 s mantém a presença; sinal com mais de 90 s sai da fila.
- Só recebe chamada quem está **online + GPS atualizado + livre** (não ocupado em corrida/entrega), aprovado e com veículo aprovado. Ficar offline no meio de uma chamada passa a chamada ao próximo online livre; rejeitar também. Aceitar exige estar online com GPS atualizado.
- **Chamada sincronizada:** ao solicitar, o passageiro vê a caixinha limpa e bem resumida “Procurando motorista…” (sem preencher a tela toda), com **status curto** (rodada/raio ou aguardando) e **tirinhas bem menores clicáveis** — **📍 Destino**, **categoria/preço** e **ℹ️ Detalhes da chamada** (tempo e explicação só ao tocar) — além de **Silenciar chamada** e **Cancelar chamada** lado a lado (+ ✕), sem bloco cheio de informação. O motorista online livre mais próximo recebe na hora uma tela de chamada enxuta, com som e vibração: **destino em tirinha no topo, telefone azul grande no centro, fundo preto, chamando/vibrando, preço e os botões Aceitar verde / Rejeitar vermelho / Silenciar laranja**, sem descrição detalhada (silenciar para o som/vibração sem recusar nem contar recusa: a chamada segue ao próximo e, se ele não aceitar, volta para quem silenciou poder aceitar; rejeitar passa ao próximo sem voltar). Passageiro e motorista consultam o servidor a cada poucos segundos: aceitar, rejeitar (passa ao próximo), ficar offline ou cancelar atualiza os dois lados. Som usa o alto-falante do aparelho (WebAudio) e vibração quando o celular permite; manter a tela do aplicativo aberta.
- Passageiro vê **quantos motoristas estão online perto dele** (1ª rodada até 15 km; 2ª rodada até 20 km) e a distância do mais próximo, atualizado a cada 15 s, **sem dados pessoais** (sem nome, placa, telefone, CPF ou matrícula; só categoria/distância após o destino).
- **Destino primeiro:** antes de colocar/escolher o destino, a tela do passageiro mostra só destino, GPS e Food — categorias Up Moto/Up Economic/Up Executive (e Up Viagem só quando o destino é em outra cidade), valores e porcentagens só aparecem depois que o destino é escolhido na lista (ou num ponto do mapa); ao apagar/editar o destino, eles somem de novo.
- Novos endpoints: `GET /api/availability?lat=&lng=&category=`, `POST /api/driver/availability`, `GET /api/driver/me`, `GET /api/passenger/me`; `/api/location` continua compatível.

## Atualização 30/12/2026 — Gestão completa, olhinho e Food 5%
- **Gestão/administrador completa** (5 toques no logo na tela do motorista, login/senha da Gestão): painel com dados reais do servidor, atualizando a cada 15 s — carros online no mapa OpenStreetMap e em lista (livre/ocupado/GPS desatualizado, desde quando, último GPS), faturamento com gráficos Dia (horas)/Semana (7 dias)/Mês (dias) e tabela hoje/semana/mês/total com divisão das corridas **83% motorista / 5% fundo de garantia / 10% empresa / 2% jurídico**, retido do fundo total e por motorista, motoristas ativos/pendentes/online, pendências de documento (CNH nº/categoria/validade/EAR, veículo/placa/ano/seguro/ar, Pix), inadimplentes = Pix de corrida/pedido aguardando confirmação (registrado, sem inventar dívida), cashbacks (saldo/gerado/usado, Food 15%), pontos 1/km com ranking, corridas/Food/restaurantes por status e categoria, aprovações de motoristas/restaurantes e últimas corridas/pedidos. Endpoint: `GET /api/gestao/overview` ganhou `dashboard` (períodos em America/Sao_Paulo).
- **Olhinho mostrar/esconder em toda senha digitável**: motorista, restaurante, entregador, Gestão e código de proteção (👁️/🙈, com rótulo acessível).
- **Aba Comércio dentro do Food — cadastro das lojas**: dentro do Food há duas abas lado a lado, **🍽️ Food — pedir** (só o cliente pede) e **🏪 Comércio — cadastrar loja/vender** (restaurante, conveniência e farmácia se cadastram para vender). Na aba Comércio, o **primeiro cadastro vem primeiro e sem entrega** (tipo, nome, endereço, cidade/UF, celular ou e-mail + senha mínimo 8, Pix; nenhum valor de entrega/frete no cadastro nem no catálogo — a entrega é calculada e cobrada só na hora do pedido do cliente); abaixo fica o login das lojas parceiras com celular ou e-mail + senha (olhinho, esqueci senha cai na Gestão da cidade). Loja logada abre direto na aba Comércio, onde ficam endereço/GPS do estabelecimento e o catálogo digital; cliente/entregador abrem na aba Food.
- **Catálogo por foto/PDF/ZIP/CSV/TXT/JSON/HTML**: foto/PDF do cardápio físico lido por OCR gratuito no aparelho (Tesseract.js/pdf.js, sem enviar a terceiros, PDF até 10 páginas); CSV/TXT (`Nome; Descrição; 25,90`), JSON (name/nome, description/descricao, price/preco) e HTML (tabela/texto do catálogo, scripts removidos e nada executado) lidos direto; **a entrega não entra no catálogo — é calculada e cobrada só no pedido**, e linhas de taxa de entrega/frete do arquivo são ignoradas na importação; ZIP é aberto só para leitura no aparelho, **sem executar arquivo algum** — aceita dentro PDF/foto/CSV/TXT/JSON/HTML, ignora outros tipos, recusa ZIP com senha, caminho inseguro (`..`), mais de 50 arquivos, arquivo interno acima de 5 MB, total aberto acima de 20 MB ou compressão suspeita; arquivo enviado até 10 MB, até 10 por vez. Itens reconhecidos aparecem editáveis (nome, descrição, preço de venda, foto ilustrada comprimida no aparelho, prévia do líquido) e nada é publicado sem salvar (`POST /api/food/menu/bulk`, até 200 itens). Item avulso também aceita descrição e foto; cardápio público mostra foto, nome, descrição e preço.
- **Food — plataforma só 5%**: 5% sobre o valor da comida após desconto/cashback; **restaurante recebe 95% líquido**; **taxa de entrega separada vai ao entregador** (não entra nos 5%); cashback existente mantido (a partir de R$ 49,90, 15% do restaurante na próxima compra, sem acumular, sem afetar entregador). Pedido/extrato e Gestão mostram plataforma 5%, líquido do restaurante e taxa do entregador; Gestão acumula por restaurante. `food_split` = restaurante 95 / plataforma 5 / entregador taxa separada. Taxa fixa de entrega urbana: moto R$ 12,00 · econômico R$ 15,00 · executivo R$ 18,00 (`food_fees`, migração `food_fees_version=1` aplica uma vez em banco já publicado sem resetar tarifas de corrida).

## Atualização 30/12/2026 — Entrega Food por distância, mínimo e áreas
- **Entrega pela distância estabelecimento → cliente** (GPS/endereços dos dois lados; estabelecimento salva endereço/GPS no cadastro ou em “Endereço/GPS do estabelecimento”): **Moto R$ 10,00 até 10 km · Economic R$ 15,00 até 6 km · Executive R$ 18,00 até 6 km · depois R$ 0,50/km em todas**. Estimativa antes de pedir: `POST /api/food/estimate`. Pedido guarda distância e quebra da entrega (base/km extra/itens).
- **Até 3 itens: mesma entrega.** Acima de 3 itens, acréscimo percentual por item extra **configurável na Gestão** (`food_fees.extra_item_pct`, protegido pelo código); padrão **0%** porque a porcentagem ainda não foi definida — sem acréscimo até a Gestão salvar um valor.
- **Pedido mínimo R$ 19,90 em comida/produtos, antes da entrega**: abaixo disso o pedido é bloqueado no carrinho e no servidor, mostrando quanto falta.
- **Entregador**: tela cheia “Nova entrega chamando” com som/vibração, endereço de entrega, distância, valor da entrega e itens, com **Aceitar entrega / Rejeitar / Silenciar alerta**; rejeitar (ou ficar offline) passa ao próximo entregador online livre mais próximo do estabelecimento. Cliente, estabelecimento e Gestão veem endereço/distância/valor no pedido/extrato.
- **Mesma tela Food, fitinhas/faixas clicáveis** separando as áreas: **🍽️ Comidas e restaurantes · 🏪 Conveniências · 💊 Farmácias** (sem bares). Cadastro por tipo (restaurante/conveniência/farmácia), busca dentro da área, catálogo digital/OCR e mesmas regras para todos: plataforma só 5%, mínimo R$ 19,90, entrega pela distância. Filtro no servidor: `GET /api/food/restaurants?area=restaurantes|conveniencias|farmacias` (ou `?type=`).
- Migração `food_fees_version=2` aplica as novas tarifas uma vez em banco já publicado, sem resetar tarifas de corrida.

## Atualização 30/12/2026 — Mapa/Satélite/3D e autocomplete instantâneo
- **Mapa GPS do passageiro com três opções na mesma tela**: **Mapa** (OpenStreetMap), **Satélite** (Esri World Imagery + nomes/limites de referência) e **3D** (MapLibre GL carregado só ao tocar em 3D + estilo aberto OpenFreeMap Liberty, câmera inclinada e prédios levantados da camada `building` do OSM quando há altura cadastrada). A escolha fica salva no aparelho. GPS (ponto azul), zoom +/-, pontos comerciais clicáveis (POIs Overpass), pino de destino e busca de destino funcionam nos três modos; tocar num POI continua usando o ponto como destino. A área **📍 Destino** fica destacada (borda azul) logo abaixo do mapa e acima dos pontos comerciais; os pontos comerciais ficam ocultos numa tirinha discreta com símbolo de restaurante/tendinha 🍽️🏪, que abre ao clicar. O **chat da conversa do passageiro com o motorista ou com a central** fica compacto no cantinho direito, no final da rolagem (depois da Central de Atendimento, sem barra fixa), com largura reduzida e mensagens com rolagem própria.
- Se o aparelho/navegador não suportar WebGL ou o 3D não carregar, o modo 3D cai para **satélite inclinado** (perspectiva CSS) sem perder GPS/POIs/destino. Créditos das fontes aparecem no canto do mapa. Atenção: a instância pública/tiles gratuitos têm limites e termos próprios; para uso comercial em escala, conferir licença/termos da Esri e considerar hospedar tiles/Photon próprios.
- **Autocomplete de destino instantâneo, letra a letra**: busca desde **1 letra**, debounce mínimo de **110 ms**, cancela a requisição anterior a cada tecla (`AbortController` + sequência para resposta velha nunca sobrescrever a nova) e mostra primeiro resultados locais instantâneos (destinos recentes + POIs próximos já carregados) e cache.
- Fonte de sugestões: **Photon (komoot) sobre dados OpenStreetMap**, feito para busca enquanto digita, com viés forte para perto do GPS (`lat/lon`, `zoom=16`, `location_bias_scale=0.1`), português (`lang=pt`) e filtro para resultados do Brasil. Sugestões mostram nome/rua, bairro/cidade/UF/CEP quando cadastrados e distância até o passageiro; setas ↑/↓ + Enter e Esc funcionam.
- **Cache**: memória + `localStorage` por texto normalizado e área aproximada do GPS (até 80 buscas, validade de 7 dias); prefixo já buscado é filtrado na hora enquanto a busca nova refina. Destinos escolhidos ficam em recentes (até 8) no aparelho.

## Atualização 30/12/2026 — Gestor/Cidade
- Área de gestão chamada **Gestor/Cidade**. O **administrador geral** cadastra cidades (**cidade, UF e população**; capitais brasileiras são reconhecidas automaticamente e também podem ser marcadas) e cadastra/revoga diretores/gestores, usando o código de proteção quando configurado.
- **Regra de quantidade**: cidade com **até 100 mil habitantes** e que não é capital tem **1 diretor ativo** (o servidor bloqueia o segundo; revogar libera a vaga). **Capital ou cidade com mais de 100 mil habitantes** pode ter **vários gestores ativos**.
- **Acesso limitado à cidade**: Gestor/Cidade entra na mesma tela oculta de Gestão com login/senha próprios e vê somente motoristas, estabelecimentos, corridas, pedidos Food, faturamento, fundo, pontos e aprovações da sua cidade (sem descrição/valores do cashback de corrida, restritos ao administrador geral). Não vê outras cidades, não cadastra/revoga gestores e **não altera tarifas gerais** (só administrador geral). Aprovação de motorista/estabelecimento de outra cidade é bloqueada no servidor.
- Motorista e estabelecimento ganharam campo **UF** no cadastro para separar cidades homônimas; registros antigos só com cidade continuam entrando pelo nome normalizado da cidade.
- **Revogar encerra as sessões na hora** e impede novo login; reativar respeita o limite da cidade. Gestor/Cidade pode trocar a própria senha inicial. Endpoints: `POST /api/gestao/cities`, `POST /api/gestao/city-managers`, `POST /api/gestao/city-managers/revoke`, `POST /api/gestao/city-managers/reactivate`, `POST /api/gestao/city-managers/change-password`; login em `POST /api/gestao/login` devolve `actor` (`admin_geral` ou `gestor_cidade`) e o overview devolve `actor`, `scope_city`, `cities` e `city_managers` já filtrados.

## Atualização 30/12/2026 — Parceiro Up Top (outro aplicativo, marca própria)
- **Parceiro Up Top**: dono de outro aplicativo mantém **marca e logo próprios**, vira **Gestor/Cidade** da cidade dele e a **base de motoristas dele fica separada, sincronizada no mesmo servidor** para as chamadas Up Top. Cadastro pelo administrador geral na Gestão (marca, dono, logo, cidade, login, celular/e-mail), com **código de convite** para o parceiro ativar e criar a própria senha (`POST /api/partner/accept`) e **chave de integração** da base.
- **Comissão**: corridas da base do parceiro dividem **motorista 83% · fundo de garantia 5% · parceiro 5% · Up Top 5% · jurídico da cidade 2%**. Sem parceiro continua **83/5/10/2**. A corrida guarda `partner_id`/`partner_share`; painel mostra base, motoristas online e ganhos do parceiro (5%) e da Up Top (5%).
- **Base de motoristas**: motorista pode se cadastrar escolhendo o parceiro, ou Gestão/parceiro adiciona/remove pela matrícula (`POST /api/gestao/partners/drivers`). Passageiro pode pedir só para a base de um parceiro (`partner_id` em `POST /api/rides`); sem isso, chama o livre mais próximo de qualquer base.
- **Sem cadastro individual na Up Top**: o aplicativo do parceiro sincroniza **localização/online, chamadas e gestão da viagem** no servidor Up Top com o cabeçalho `x-partner-key`: `POST /api/partner/integration/drivers/location` (cria/atualiza o motorista externo pelo `external_id`, sem login/senha Up Top), `GET /api/partner/integration/calls`, `GET /api/partner/integration/rides` e `POST /api/partner/integration/rides/:id/accept|reject|start|finish|cancel`. Revogar o parceiro encerra acesso Gestor/Cidade, sessões e chave de integração.

## Atualização 30/12/2026 — Tela inicial simples, login celular/e-mail, esqueci senha, agendamento e fechamento
- **Tela inicial simples, sem informações**: logo pequeno com o nome **“Up Top Brasil”** dentro do card inicial, logo acima da pergunta “Você quer logar em qual serviço?” (Passageiro, Motorista, Food), e depois **Primeiro cadastro** ou **Já tenho cadastro**. Sem topo/cabeçalho grande. Central de Atendimento e nota de privacidade só aparecem depois de escolher o serviço. **Informações só após login.**
- **Primeiro acesso e login de todos os perfis com senha por celular ou e-mail + senha**: motorista/entregador, restaurante/conveniência/farmácia, Gestão (administrador geral) e Gestor/Cidade/parceiro. Cadastro aceita celular **ou** e-mail (e-mail validado e único) e senha mínima de 8 caracteres, com olhinho. Logins antigos (matrícula/login) continuam aceitos. **Passageiro/cliente Food continua sem senha e sem e-mail**: nome + CPF + celular no primeiro cadastro; retorno só CPF ou celular; fica logado no aparelho reconhecido.
- **Esqueci minha senha**: o pedido (`POST /api/password/forgot`) **cai na Gestão da cidade da conta**. O Gestor/Cidade (ou administrador geral) vê o pedido no painel, **gera o link de redefinição** e envia para o contato da pessoa (botões WhatsApp/e-mail). Link de **uso único, expira em 2 horas**; gerar outro invalida o anterior. A pessoa cria a nova senha em `/redefinir-senha?token=...`; **a Gestão não vê nem define a senha**. Gestor de outra cidade não vê o pedido e ninguém gera link para a própria conta.
- **Viagem agendada/programada**: passageiro escolhe destino, categoria e dia/hora; **o servidor guarda** (`POST /api/scheduled-rides`). Na hora, o servidor marca “aguardando confirmação” e, com a permissão do passageiro (botão “Permitir vibração/chamada”), o aplicativo **vibra, toca e mostra a tela de chamada** (notificação do navegador se autorizada). Ao **aceitar**, o GPS atual do passageiro aciona automaticamente o **motorista livre mais próximo** no mapeamento. Limite honesto: com o aplicativo fechado não há push nativo na versão web; a chamada dispara ao abrir/voltar ao aplicativo (verificação a cada 15 segundos com ele aberto).
- **Fechamento diário do motorista**: o dia **fecha à 00h** (Brasília). O servidor gera o **Pix da comissão da plataforma** (10% Up Top; com parceiro, 5% Up Top + 5% parceiro — fundo de garantia e jurídico aparecem no fechamento, fora deste Pix), com vencimento às **10h do dia seguinte**. Não pagou: **inadimplente, perde o acesso às corridas** (não fica online nem recebe chamada) até pagar; o login continua aberto só para ver/pagar o fechamento. Pagou (botão “Já paguei” no app ou confirmação da Gestão): **libera na hora**. A Gestão vê todos os fechamentos, inadimplentes, confirma pagamento e pode **reabrir** se o Pix não cair. O administrador geral cadastra a **chave Pix da plataforma** na Gestão (com código de proteção) para o Pix ser gerado automaticamente. Sem confirmação bancária automática (webhook do banco), a liberação é pela declaração do motorista conferível/reversível pela Gestão.
- **Ícones de serviço**: passageiro com **símbolo de mala**, motorista com **cabeça de choferzinho** (bonezinho de chofer) e **Food em vermelho e amarelo**, com **talheres cruzados simples** (garfo amarelo e faca branca, sem prato) na fitinha do Food (sem motinha, só os talheres cruzados, como placa de restaurante em miniatura) (tela inicial, faixa do passageiro, login e topo da área Food).

- Passageiro: ao tocar em Passageiro, o campo **Entrar** (CPF ou celular, sem senha) já aparece aberto, com Primeiro cadastro ao lado. Se houver acesso salvo no aparelho, ele é conferido no servidor (`/api/passenger/me`); acesso expirado/inválido é apagado e a tela de entrar volta a aparecer. Dentro da área do passageiro há o botão **Entrar com outro CPF/celular** para trocar de conta.
- **Mapa GPS ainda maior do passageiro**: o mapa ficou ainda maior (84vh, mínimo 540px, máximo 980px; Mapa/Satélite/3D continuam iguais) e o **símbolo/logo oficial da Up Top desceu um pouco e ficou dentro do mapa, no canto superior esquerdo**, numa pílula sobre o GPS, com a **letra inicial do nome do passageiro** num círculo de perfil logo ao lado (com o nome). Os botões Mapa/Satélite/3D e zoom/GPS ficam logo abaixo dessa pílula. A inicial vem do cadastro/login e da conferência do acesso salvo (`/api/passenger/me`), e é limpa ao trocar de conta. O **topo grande** (logo grande + título) foi removido de todas as telas; o logo pequeno na tela de login do motorista mantém os **5 toques** que abrem a Gestão oculta.
- **Cliente sem informação demais — valor sugerido por categoria ao escolher o destino**: sem valores antes do login/destino; ao escolher o destino, **Up Moto / Up Economic / Up Executive** aparecem num **painel de fundo preto padrão Up Top com azul padrão**, em **tirinhas/abas menores clicáveis empilhadas** (uma embaixo da outra, não cartões/opções), cada tirinha só com **nome, tempo/distância curta e preço em azul, com pequena luz/forma azul atrás do preço**; o **preço do cliente é calculado pela rota das vias/GPS até o destino** (OSRM gratuito, tempo da rota; sem resposta do mapa de rotas, cai para a linha reta sem travar) (**Up Viagem** só quando o destino é em outra cidade), sem parágrafo, disponibilidade detalhada, seletor duplicado nem bloco de informações extras; tocar numa tirinha seleciona a categoria e mostra só a confirmação compacta **Confirmar e chamar motorista · preço**. No Food do cliente saíram a tabela de entrega e a divisão 5%/95%: carrinho mostra só produtos e pedido mínimo; em **Continuar para confirmação** aparecem produtos, entrega, endereço, pagamento e **total a pagar**, antes de **Confirmar pedido**. Pedido confirmado e “Meus pedidos” do cliente mostram só produtos, desconto, entrega e total. No servidor, passageiro/cliente não recebe divisão da corrida (83/5/10/2), 5%/líquido do restaurante, quebra da entrega nem tabelas (`/api/fares` e tabelas só com login da Gestão; a estimativa da corrida devolve só os valores sugeridos das categorias para aquele destino, sem tabelas/divisão). Motorista, comércio e entregador continuam vendo as informações deles.
- **Demandas na Gestão**: o painel ganhou a seção **📥 Demandas — corrida e entrega (arquivo da Gestão)**, com corridas e entregas Food por status/categoria, online livres/ocupados, inadimplentes e as **tabelas internas** de corrida e entrega, divisões 83/5/10/2 e 83/5/5/5/2 e regra Food 5%/95% — tudo só na Gestão, para a boa gestão das demandas de corrida e entrega.
- **Food limpo + desconto a partir de R$ 49,90**: ao abrir o Food aparece só o nome **Food**, as abas **Food — pedir / Comércio — cadastrar loja** e **Primeiro cadastro** ou **Já tenho cadastro** (sem textos de explicação). Depois de entrar, ficam as fitinhas **Comidas e restaurantes / Conveniências / Farmácias**, busca, estabelecimentos e carrinho, com uma única frase curta: **15% de desconto na próxima compra neste estabelecimento em compras a partir de R$ 49,90** (antes era acima de R$ 50,00; compra de exatamente R$ 49,90 já gera o desconto, pago pelo estabelecimento, sem acumular). Pedido mínimo e entrega/total continuam aparecendo só no carrinho/confirmação, antes de pagar.
- **Antes do cadastro/login, nenhuma informação**: telas de entrada (inicial, Passageiro, Motorista, Food/Comércio e Gestão) mostram só o nome do serviço, **Primeiro cadastro** ou **Já tenho cadastro** e os campos — sem textos de explicação, sem valores e sem porcentagens, para a pessoa primeiro fazer o cadastro/login. Central de Atendimento e nota de privacidade só aparecem **depois de logar**. Dentro do Food, o cliente não vê a aba Comércio (valores/divisão da loja) e a loja logada sozinha não vê a aba Food do cliente; as informações de cada segmento aparecem só dentro dele, depois de entrar. No servidor, lista de estabelecimentos/cardápio e estimativas de corrida/entrega exigem login do segmento, e o cliente não recebe a divisão interna da loja.
- **Motorista faz corrida OU entrega — um serviço por vez + fluxo Food completo**: o mesmo motorista de aplicativo também trabalha com entrega Food, mas fazendo um serviço não recebe nem aceita outro (corrida em andamento bloqueia entrega e entrega em andamento bloqueia corrida; aceite direto também é recusado no servidor com `active_service`, inclusive na integração do parceiro). Fluxo: cliente pede → estabelecimento **aceita e prepara** (informa o tempo de preparo, status `preparando`, ainda sem entregador) → enquanto prepara, **o próprio estabelecimento aciona o entregador** (`call-delivery`, só ele pode), chamando o motorista livre mais próximo do estabelecimento, que tem **até 15 minutos para estar lá para a coleta** (prazo na chamada) → entregador aceita/rejeita (rejeitar passa ao próximo) → **coletou** (`start`, só após aceitar) → entrega ao cliente e recebe o pagamento (`finish`, só após coletar): no **Pix** finaliza na hora; no **cartão/dinheiro** fica `retornando_estabelecimento` (continua ocupado) e volta para deixar a maquininha/prestar contas — o estabelecimento **confirma o retorno** (`confirm-return`) e só aí a entrega finaliza, o desconto de 15% é liberado e o motorista fica livre. Cliente vê só o status amigável (`status_label`) e o preparo estimado.
- **Monitoramento de veículos na Gestão (GPS por cidade)**: a Gestão mostra **quantos veículos estão trabalhando em cada cidade** (total, livres, ocupados, em movimento, parados e GPS atualizado) em tabela + mapa + lista, atualizando com o painel. A velocidade vem do GPS do aparelho (`coords.speed`) ou é calculada no servidor pela distância/tempo entre os sinais; veículo a partir de 6 km/h aparece com **bolinha laranja/vermelha piscando (em movimento)** e veículo parado com **bolinha parada** (no mapa do passageiro, o destino/ponto parado também fica fixo).
- **Menu do motorista + taxa de cadastro em 5 dias + indicação em 24h**: área do motorista com menu no padrão Up Top (foto/inicial, nome, estrela/avaliação, **Taxa de Aceitação** e **Taxa de Finalização** reais — `--` sem histórico — e itens **Ganhos, Recompensas, Meus seguros, Indique e ganhe, Central do Entregador, Configurações, Educação, Central de Segurança e Ajuda**, cada um abrindo seus dados reais: ganhos hoje/total, fundo de garantia, seguro/veículo, código/link de indicação, documentos/status, categoria/Pix editáveis, orientações, GPS/monitoramento e Central de Atendimento). Taxa cadastral inicial de **R$ 49,99 para a central** no primeiro cadastro, com link de pagamento Pix: o motorista **já pode fazer corrida/entrega** e tem **5 dias para pagar**; só depois do vencimento sem pagar ele não fica online nem recebe chamadas, até pagar (link/área dele, central confirma/reabre na Gestão). **Indique e ganhe — 24h:** cada motorista tem código/link de indicação; se um amigo se cadastrar pelo código/link **em até 24h do cadastro de quem indicou**, quem indicou fica **isento da taxa** (o amigo tem a própria taxa, com seus 5 dias e suas 24h para indicar). Indicação depois das 24h fica registrada, sem isenção. Motoristas anteriores à regra e externos de parceiro seguem isentos; quem já estava pendente ganhou novo prazo de 5 dias e 24h de indicação na atualização.
- **Mapa em tela mais cheia + localizador com triângulo + ícones sobre o mapa**: mapa do passageiro em largura total da tela e altura de tela cheia (`calc(100dvh - 92px)`, mínimo 560px), mantendo o mapa gratuito OpenStreetMap/Mapa-Satélite-3D e o destino destacado logo abaixo. **Logo oficial pequeno + inicial/nome de quem está logado sempre à esquerda, por cima do mapa** — passageiro e também **motorista/entregador**, que ganhou mapa próprio (68dvh, largura total) com a mesma pílula logo+perfil à esquerda, Mapa/Satélite/3D (no motorista o 3D cai para vista de satélite), zoom/GPS. Localizador igual à referência: **círculo azul/branco com triângulo/seta de direção no meio**, girando conforme o `heading` do GPS (parado ou em movimento; em movimento o anel fica laranja/vermelho piscando), destino continua pino fixo e veículo em movimento na Gestão continua bolinha laranja/vermelha piscando. Ícones redondos próprios Up Top sobre o mapa: **menu** (passageiro vai ao destino; motorista abre o menu), **escudo de segurança/ajuda** e **cone de ocorrência** (abrem a Central de Atendimento recolhida; cone também abre o chat com “Ocorrência no mapa: ”), **camadas** (alterna Mapa → Satélite → 3D). Tela inicial: logo oficial de 56px + “Up Top Brasil” e pergunta “Você quer logar em qual serviço?” menor (19px).

- **Sem faixa de aparelho logado + perfil clicável + três pontinhos + localizador com zoom**: removida a faixa “Passageiro logado neste aparelho / Entrar com outro CPF/celular” de cima do mapa (e equivalentes do motorista/entregador e do comércio), e o **mapa sobe/preenche todo esse espaço** (`margin-top:-16px`, altura `calc(100dvh - 16px)`). Fica só **logo oficial + inicial/nome à esquerda, por cima do mapa**; tocar no perfil abre painel com as informações do próprio usuário (nome, matrícula, celular/e-mail, CPF mascarado, pontos do passageiro e a frase dos 5% de cashback; motorista/entregador abre informações dele e o menu existente; comércio tem tirinha de perfil), com “Entrar com outro CPF/celular” / “Sair deste aparelho” dentro do perfil. Menu **⋮ de três pontinhos** sobre o mapa, resumido e clicável (perfil, destino/agendar/pontos/corridas/central no passageiro; perfil, menu, ganhos, indique, fechamento, central e sair no motorista/entregador). O **localizador com triângulo acompanha o zoom**: zoom maior = localizador maior, zoom menor = menor, com limites de **26px a 62px** (46px no zoom 16), em Mapa/Satélite/3D e no motorista/entregador, mantendo direção/heading e anel laranja/vermelho piscando em movimento.
- **Entrega Food para outra cidade = Viagem**: se a cidade da entrega é diferente da cidade cadastrada do estabelecimento, a entrega entra na categoria **Viagem** com a mesma métrica da corrida Viagem (**R$ 60,00 até 15 km, depois R$ 4,00/km**, lida da tarifa Viagem da Gestão), chamando motorista categoria Viagem/Todos; valor aparece só na confirmação, antes de pagar (“Entrega Viagem (outra cidade)”). Cliente informa **cidade/UF da entrega** no Food (campos novos). Detecção no servidor (`foodDeliveryCategory`), nesta ordem: cidade/UF informada x cidade/UF do estabelecimento; cidade/UF escrita no endereço (ex.: “Chapecó/SC”); sem cidade identificável, distância acima de 20 km trata como intermunicipal e até 20 km mantém a categoria urbana escolhida (conservador). Mesma cidade mantém Moto R$ 10 até 10 km / Economic R$ 15 até 6 km / Executive R$ 18 até 6 km + R$ 0,50/km.
- **Informação resumida em tirinhas/faixas clicáveis**: telas de passageiro/motorista/entregador/Food minimizadas — mapa grande, destino/chamada e pedido visíveis; o resto abre só ao clicar: menu do motorista/entregador (Ganhos, Recompensas, Meus seguros, Indique e ganhe, Central do Entregador, Configurações, Educação, Central de Segurança, Ajuda), fechamento do dia, minhas corridas/entregas, chat, pontos comerciais, agendar viagem e Central de Atendimento. Divisões internas/tabelas/configurações/históricos detalhados ficam na **Gestão** (detalhada); motorista vê só o dele necessário (sem a divisão 83/5/10/2 na tela dele) e cliente vê o valor sugerido por categoria ao escolher o destino e confirma antes de chamar/pagar; no Food, entrega/total na confirmação.

- **Cores personalizadas + entregador é motorista**: fundo geral do aplicativo **preto**; área de **mapa branca/clara** (passageiro com destino destacado claro logo abaixo do mapa); **Food vermelho** (talheres cruzados, sem motinha, amarelo só como detalhe do ícone); área de **motorista/entregador azul**; **Gestão preta e detalhada**; **logo oficial continua preto, do mesmo jeito salvo, sem redesenho**. O Food não tem login/cadastro separado de entregador: quem entrega entra/cadastra junto na área azul de motorista (“Sou motorista/entregador — entrar ou cadastrar”), porque não deixa de ser motorista, e recebe entrega Food um serviço por vez. No cadastro/configurações do motorista, tipo de veículo/serviço: **Up Moto, Up Economic, Up Executive, Up Viagem, Entrega e Todos** — **Todos** é para quem atender todos os requisitos (corridas + Viagem + Entrega); categoria **Entrega** habilita chamadas Food (qualquer categoria de entrega) sem receber corrida de passageiro.
- **Entrega Food: média das rotas do mapa + fila programada pelo preparo**: a distância estabelecimento → cliente é conferida pelo mapa com **OSRM gratuito** (`alternatives=3`, instância pública `router.project-osrm.org`; `OSRM_BASE_URL` troca a instância, `FOOD_ROUTE_ROUTING=off` desliga). Havendo **duas ou mais rotas**, calcula cada rota pela tarifa vigente e usa a **média — distância média e valor médio resultante**; independente da rota que o entregador seguir, **ele ganha a média**, e é esse mesmo valor que o cliente confirma antes de pagar (cliente vê só km médio + entrega + total, sem detalhe das rotas). Rota única usa a rota do mapa; OSRM fora/timeout/sem rota cai para a distância em linha reta de antes, sem quebrar o pedido. Estimativa e pedido reusam as mesmas rotas (cache 10 min por origem/destino). Pedido grava quantidade/km/valores das rotas, média e fonte; **Gestão** mostra rotas/média/ganho/pronto/fila. Tela de chamada do entregador mostra **“Você ganha nesta entrega”**, distância média (nº de rotas quando >1), coleta/entrega e **Aceitar entrega / Rejeitar / Silenciar alerta**; rejeitar passa ao próximo e não rechama quem recusou. **Fila programada:** restaurante aceita e informa **pronto em X min** (ex.: 20) e o pedido entra em `fila_entrega_programada` — o entregador **não fica preso esperando**: o servidor só chama o livre mais próximo quando dá tempo de ele chegar ao estabelecimento na hora de ficar pronto (distância dele até o restaurante a ~30 km/h + 2 min de margem, mínimo 3 min; verificação a cada 10 s e nas consultas do app). Restaurante pode atualizar o tempo (“pronto em X min”) ou tocar **“Já está pronto — chamar entregador agora”**: já pronto chama na hora, com **coleta em até 15 minutos** como limite operacional (na fila programada, alvo = horário de ficar pronto, limite = pronto + 15 min). Um serviço por vez, Viagem outra cidade e tarifas Food vigentes preservados.


## Atualização 30/12/2026 — login salvo naquele aparelho + banco que não zera

**Causa do erro “não fica salvo”:** no Render Free o disco é temporário
(`DB_PATH=/tmp/uptop.db`). Deploy/reinício apaga o SQLite — e com ele
cadastros, sessões, cashback, pontos, ganhos, lojas, pedidos e corridas.
Não é o aparelho que esquece: é o servidor que zerava. **Não há
persistência garantida no `/tmp`.**

**Sessão por aparelho (corrigido):**
- Cada aparelho tem um ID próprio (UUID gerado pelo app, guardado só
  naquele aparelho; sem IMEI/hardware). A sessão fica vinculada a esse
  aparelho no servidor, com último acesso registrado.
- Logou uma vez, fica logado **naquele aparelho** (sessão de 365 dias,
  renovada a cada uso) e reabrir o link restaura só aquele usuário/perfil.
- Erro de rede/servidor dormindo **não apaga** o login salvo.
- Outro aparelho exige login/documento de novo; token copiado para outro
  aparelho é recusado. Sessão não é compartilhada entre aparelhos.
- Passageiro/cliente Food: volta só com CPF ou celular (sem senha); o
  aparelho guarda nome+CPF+celular e, se o servidor tiver zerado, o
  cadastro é restaurado automaticamente pelo documento.
- Motorista/entregador, loja/comércio, Gestão e Gestor/Cidade/parceiro:
  sessão salva no aparelho (senha nunca guardada no aparelho); se a sessão
  não existir mais no servidor, a tela pede login celular/e-mail + senha,
  sem recadastro — e, por segurança, conta com senha/Gestão **não** é
  recriada automaticamente se o servidor zerou.
- Só sai ao tocar **Sair / trocar de conta neste aparelho**. A Gestão vê
  os aparelhos vinculados (último acesso) e pode **revogar um aparelho**.

**Banco persistente externo gratuito (prioritário):**
Com `DATABASE_URL` configurada, o servidor restaura **todos os dados** do
Postgres ao subir e salva de volta após alterações (cadastro, login,
corrida, pedido, cashback, pontos, ganhos, Gestão, lojas) — atualização
não apaga clientes. Na Gestão: **💾 Backup e banco de dados** mostra a
situação, salva agora no banco externo e exporta o backup completo (.db).

Opções gratuitas conferidas em 30/12/2026:
- **Neon (recomendado):** Free sem expiração, 1 GB de Postgres/projeto,
  100 CU-horas/mês/projeto, 5 GB de transferência; ao passar da cota,
  suspende até o mês seguinte (não apaga). https://neon.com/docs/introduction/plans
- **Supabase:** Free 500 MB/projeto, 2 projetos ativos; pausa após
  ~1 semana de baixa atividade (precisa retomar no painel).
- **Render Postgres Free: NÃO usar** — expira em 30 dias, +14 dias de
  carência e apaga os dados; sem backup. https://render.com/docs/free

**Passo exato (precisa do cadastro/confirmação do proprietário, grátis):**
1. Criar conta gratuita no Neon (neon.com) com o e-mail/Google do
   proprietário — ele digita/confirma na tela oficial; nunca passar senha
   ou a connection string na conversa.
2. No Neon: **Create project** (nome `up-top-brasil`, região mais próxima,
   ex.: South America/São Paulo se disponível, senão US East).
3. Copiar a **connection string** (Postgres, com `sslmode=require`).
4. No Render → serviço `up-top-brasil` → **Environment** → adicionar
   `DATABASE_URL` com esse valor → **Save** (o serviço reinicia sozinho).
5. Conferir em `/api/health`: `persistence.mode: "postgres"` e
   `persistent: true`. A partir daí, deploy/reinício restaura tudo.
6. Antes de qualquer atualização grande, na Gestão exportar o backup
   completo (.db) e guardar o arquivo.

## Mapa e busca de destino

- Busca “Para onde vai?”: sugestões desde a primeira letra, resultados locais/cache imediatos e proxy do servidor (`/api/geocode/suggest`) com Photon (`lang=default` — `pt` retornava erro 400 e era a causa de não puxar endereço) e fallback Nominatim pt-BR.
- Google Maps oficial: configure `GOOGLE_MAPS_API_KEY` no Render ou cole a chave na Gestão (🗺️ Google Maps). No Google Cloud, ative **Maps JavaScript API** e **Places API**, restrinja a chave por domínio (`up-top-brasil.onrender.com`). Com chave, mapa + Places Autocomplete viram padrão; sem chave, continua o mapa aberto atual. Não são usados tiles Google não oficiais.

## Atualização 30/12/2026 — chat, polimento profissional e cadastro/persistência de todos os serviços

- **Chat após aceite (corrida e entrega)**: ao aceitar, abre a conversa sincronizada (compacta, alinhada à direita no final da rolagem). Motorista/entregador tem mensagens prontas — corrida: **A caminho, Cheguei, Estou no local, Iniciei a viagem**; entrega: **A caminho, Cheguei, Estou no local, Coletei o pedido, Saindo para entrega** — e também pode digitar livremente. Passageiro/cliente Food digita a mensagem livre que quiser; estabelecimento participa do pedido. Só participantes da corrida/pedido e Gestão autorizada (administrador geral ou Gestor/Cidade da cidade) leem/enviam; entregador só entra depois de aceitar. Mensagens atualizam automaticamente e o QR Pix continua no chat.
- **Polimento profissional**: tipografia, hierarquia, espaçamentos, cards, botões, campos, tirinhas clicáveis, tabelas da Gestão, foco visível, responsividade e estados padronizados de **carregando, vazio e erro** nas listas principais. Mantidas as cores — fundo preto, mapa branco/claro, Food vermelho, motorista azul, Gestão preta detalhada e logo oficial preto intacto — e as regras de informação: antes do login nenhuma informação/valor; depois só o segmento resumido em tirinhas; detalhes na Gestão; sem identidade pessoal e sem promessas não comprovadas.
- **Cadastro, Entrar e dados guardados em todos os serviços**: Passageiro e cliente Food (mesmo cadastro, retorno por CPF/celular), Motorista/Entregador (mesmo cadastro), Comércio, Gestão, Gestor/Cidade e Parceiro têm área de cadastro/ativação e entrada. O Parceiro agora ativa o convite na própria tela da Gestão, cria a senha e entra como Gestor/Cidade. Sessão fica naquele aparelho por 365 dias renovados no uso; outro aparelho exige entrar de novo. Cadastros, sessões, aparelhos, corridas, pedidos, cardápios, mensagens, agendamentos, fechamentos, pontos, benefícios, históricos, gestores e parceiros ficam no banco e são salvos no Postgres externo (Neon via `DATABASE_URL`) após alterações; a restauração confere a integridade do snapshot antes de usar. Na Gestão, o backup mostra a contagem de todos esses dados, salva agora no banco externo e exporta o `.db` completo.

- **Categorias e valores sugeridos (30/12/2026)**: nomes exibidos **Up Moto, Up Economic, Up Executive e Up Viagem** (Economic/Executive em inglês, como Cleilton pediu), consistentes na chamada do passageiro, cadastro/configurações do motorista e Gestão; chaves internas `economico`/`executivo` e tarifas não mudam de nome no banco. **Up Moto começa em R$ 9,90** (antes R$ 9,89; migração só troca esse valor inicial salvo), **Up Economic R$ 14,89** e **Up Executive R$ 17,98** permanecem, km extras iguais. Ao digitar/escolher o destino (logado), a área de serviços fica em **tirinhas/abas menores sobre fundo preto padrão Up Top**, só **nome, tempo/distância curta e preço azul com pequena luz azul atrás** por categoria, com o **preço calculado pela rota das vias/GPS até o destino** (mesma rota na estimativa e ao confirmar a chamada; fallback linha reta se o OSRM não responder); **Up Viagem** só aparece quando o destino é em outra cidade (cidade do destino x cidade do GPS via `/api/geocode/reverse`; sem cidade identificável, acima de 20 km). Sem valores antes do login/destino, sem bloco de informações extras nessa área e com confirmação compacta antes de chamar/pagar.

## Gestão — Brasil, estados, municípios e hierarquia

- **Gestão 0001** é o criador/administrador geral, único que vê todos os estados, municípios, gestores e veículos.
- Cada gestor de estado ou município recebe código sequencial de 4 dígitos (**Gestão 0002, 0003, 0004…**) somente quando a Gestão 0001 aprova/libera; sem código aprovado, sem acesso. A Gestão 0001 pode aprovar e revogar.
- Gestor aprovado entra com código Gestão, login/celular/e-mail e a própria senha (convite de ativação quando não há senha inicial) e abre só a sua área: gestor de São Paulo só vê São Paulo.
- Área **Brasil > estado/UF > município** na Gestão, com municípios reais da API pública do IBGE (sem chave/custo, cache de 7 dias; sem internet, usa municípios cadastrados/ativos) e monitoramento de veículos online filtrável por estado/cidade: livres, ocupados, em movimento, parados e GPS, em mapa e lista.

## Up Food, Up Delivery, Up Shopping e chamada

- **Up Food** (vermelho, talheres cruzados, sem motinha): só restaurantes.
- **Tela inicial minimizada**: só **Passageiro, Motorista, Up Food e Up Shopping** visíveis, com **Negócios** embaixo. O **Up Delivery não aparece como serviço na tela inicial**; ele continua como logística/entregador interno sincronizado (rota `/delivery` e dados preservados), pela mesma fila/média de rotas e regras de entrega vigentes. Farmácias, conveniências, mercados e outros comércios da cidade, sem bares, cadastram-se em **Negócios**.
- **Up Shopping** é o quarto serviço visível da tela inicial, no lugar do Up Delivery, na **mesma cor roxa** e com **sacolinhas de compras**, para fomentar a venda de produtos da região, com as mesmas regras e sem taxas novas. A logística é do time **Up Delivery**, sincronizado: o cliente compra, a loja aceita/separa, chama o entregador mais próximo pela mesma fila/média de rotas e ele coleta na loja e entrega ao cliente. O nome exibido é Up Shopping; a chave interna `ecommerce` e a rota antiga `/ecommerce` continuam funcionando (a nova `/shopping` também abre a mesma área), sem quebrar dados guardados.
- **Isolamento por segmento**: clicar **Up Shopping** abre só Up Shopping (mapa e lojinhas regionais, busca de produtos e lojas), sem tirinhas de Up Food/conveniências/farmácias/mercados; **Up Food** só restaurantes; **Up Delivery** só conveniências/farmácias/mercados e encomenda. **Motorista** abre só a área do motorista (chamada, mapa, ganhos/menu e Gestão oculta pelos 5 toques no logo da tela de login do motorista), sem lista de outros serviços. O único outro serviço dentro de uma tela é o **Up Food abaixo do destino do passageiro**. Troca de serviço só pelo **perfil/menu** (passageiro e Up Food/Up Delivery/Up Shopping), sem faixa de serviços misturando as telas.
- **Cadastro de lojista regional (modelo e-commerce, mesma página)**: em Negócios ou na aba de comércio do segmento, o cadastro é em 3 blocos na mesma página — 1) loja e responsável (categoria só do segmento, nome, responsável, CPF/CNPJ), 2) endereço e região de atendimento (bairro, cidade/UF, bairros/região atendida e horário), 3) acesso e recebimento (celular/e-mail, senha com olhinho e Pix). Depois do cadastro/login, na mesma área ficam catálogo digital e **Gestão do meu negócio** regional (categoria/dados regionais, pedidos, produtos, vendas e líquido). Documento e responsável só aparecem para o próprio lojista/Gestão, não para o cliente.
- **Up Shopping — mapa e lojinhas regionais**: dentro do Up Shopping há mapa com GPS do cliente e pinos das lojinhas regionais aprovadas, mais cartões das lojinhas com bairro/cidade, distância, região de atendimento e horário; tocar numa lojinha filtra os produtos dela.
- **Negócios** (embaixo dos 4 serviços; rota `/negocios` abre a inicial com a área expandida) é o cadastro de **todos os segmentos, lojistas e parceiros**: restaurante Up Food, comércio Up Delivery (farmácia/conveniência/mercado/outro), loja Up Shopping e Parceiro Up Top. Lojistas têm cadastrar ou entrar com senha e olhinho e, ao entrar, escolhem/ajustam a **categoria do negócio** e têm **Gestão do meu negócio** no aplicativo (pedidos recebidos, produtos do catálogo, vendas e seu líquido/resumo do segmento, sem expor divisão interna) e catálogo digital por foto/PDF/ZIP/HTML/arquivos; parceiro ativa o cadastro com convite e senha com olhinho ou entra pelo login já cadastrado. Abrir por Negócios cai direto na aba de comércio, mesmo se passageiro/motorista já estiver logado no aparelho, e o segmento escolhido é preservado após cadastro/login do lojista.
- Chamada de corrida: o celular do passageiro/cliente **vibra e toca** (toque de telefone repetido) enquanto chama, com botão **Silenciar chamada**; o motorista mais próximo vibra e toca buzina **bi-bi-bi** repetida, e vê só destino em tirinha no topo, telefone azul grande no centro, fundo preto, chamando/vibrando, preço e Aceitar/Rejeitar/Silenciar. O som e a vibração são **desbloqueados no toque** (passageiro em “Confirmar e chamar motorista”, motorista em “Ficar online” e em qualquer toque na tela), porque o navegador só libera áudio/vibração a partir de um gesto da pessoa — sem isso a chamada chegava muda e sem vibrar. Silenciar, cancelar, aceitar ou rejeitar **para som e vibração na hora**. Silenciar (motorista) não recusa: segue ao próximo e volta se ele não aceitar. Rejeitar passa ao próximo sem voltar. Limite honesto: som/vibração dependem do aplicativo aberto na tela e das permissões/modo do aparelho (silencioso, não perturbe e economia de bateria podem abafar); sem push nativo na versão web.

## Troca de serviço, encomenda Up Delivery e busca Up Shopping (30/12/2026)

- Logado uma vez, a pessoa continua logada **naquele aparelho** (sessão de 365 dias renovada a cada uso, vinculada ao aparelho). Não há faixa de serviços no topo misturando as telas: a troca é só pelo **perfil/menu** do passageiro e das áreas Up Food/Up Delivery/Up Shopping, onde abre **Mudar / pesquisar serviço**, com pesquisa e botões para Passageiro, Motorista/entregador, Up Food, Up Delivery, Up Shopping e Negócios — trocar de serviço não pede novo login do cadastro já salvo naquele aparelho. A área do motorista não mostra outros serviços. O login de cliente é o mesmo para corrida, Up Food, Up Delivery e Up Shopping.
- **Up Delivery — encomenda:** cliente logado chama entregador para levar encomenda a outro bairro/cidade informando coleta e entrega (endereço pesquisável ou GPS, cidade/UF), descrição, recebedor, quantidade, categoria e pagamento. O valor aparece só na confirmação, antes de pagar, pelas regras vigentes da entrega (média das rotas quando houver; outra cidade entra como Viagem), sem taxa nova e sem pedido mínimo de produtos. Confirmado, chama o entregador livre mais próximo da coleta, sincronizado, com chat após aceite, coleta, entrega e finalização sem retorno a estabelecimento.
- **Up Shopping — busca de produto:** digitando roupa, calçado, tênis etc., busca nos catálogos das lojas cadastradas/aprovadas (`GET /api/shopping/search`, só depois do login), mostra produto, preço, loja, distância, **produto disponível nesta loja** e **disponibilidade de entrega** pelo Up Delivery conforme entregadores livres perto da loja. O valor da entrega continua aparecendo só na confirmação do pedido.

## Foco passageiro e motorista (30/12/2026)

- Por enquanto o foco é **passageiro e motorista**. Ao clicar em **Up Food, Up Shopping, Up Delivery ou Negócios** (tela inicial, tirinha Up Food abaixo do destino do passageiro, perfil/menu de serviços ou rotas `/food`, `/shopping`, `/ecommerce`, `/delivery`, `/negocios`), o aplicativo mostra exatamente **“Indisponível por enquanto para essa região.”** e permanece na tela atual. Passageiro e motorista funcionam normalmente.
- **Nada foi apagado**: código, cadastros, catálogos, pedidos e dados desses serviços continuam salvos no servidor/banco. A trava é só na entrada (`UNAVAILABLE_SERVICES` em `public/index.html`); para reativar os serviços depois, basta esvaziar essa lista.

## Mapa e chamadas — todo o Brasil (30/12/2026)

- **Mapa liberado para todo o Brasil, todas as regiões**, sem trava de cidade, estado ou região: sem GPS, o mapa abre no Brasil inteiro; com GPS, centra na pessoa. Busca de destino vale para endereços de todo o Brasil (viés apenas pela proximidade do GPS, sem bloquear outras cidades/estados).
- **Pode pedir em qualquer lugar do Brasil; disponibilidade/busca por cidade/estado e chamada por GPS em rodadas**: cada cidade é identificada pelo **código do município/IBGE quando possível** (sem código, nome do município + UF). Site e aplicativo têm busca por cidade/UF ou estado (`/api/public/availability`, `/api/public/cities`) para conferir motoristas disponíveis. **GPS obrigatório do passageiro e do motorista** (sem GPS atual, passageiro não pede e motorista não fica online/recebe/aceita). A **1ª rodada** considera motoristas online/aprovados/livres **em até 15 km** do passageiro; sem aceite/ninguém nessa rodada, a **2ª rodada amplia para até 20 km** — cidade vizinha dentro do raio (ex.: 7 km) pode atender já na 1ª rodada; além de 20 km/região distante nunca entra, mesmo sendo o único online. A fila é **ordenada pela distância real nas vias/mapa (OSRM Table, motorista → passageiro)**; OSRM fora/timeout/sem rota cai para **linha reta**, sem travar a chamada (`CALL_ROUTE_ROUTING=off` desliga e força linha reta). Disponibilidade por GPS retorna `coverage: "raio_15_20km"`, `first_round_max_km: 15`, `second_round_max_km: 20`, `max_km: 20`, `gps_required: true`, `city`/`uf`/`city_code`; busca sem GPS retorna `coverage: "cidade"` ou `"estado"`.
- **Up Food, Up Shopping, Up Delivery e Negócios** mostram **“Indisponível por enquanto para essa região.”**, com código e dados salvos.

## Chamada — GPS obrigatório, 15s por motorista, ciclo de 90s, rodadas 15/20 km pelas vias (30/12/2026)

- **Rodadas por raio**: **1ª rodada até 15 km**; se ninguém aceitar/estiver livre, **2ª rodada até 20 km** (rodadas seguintes continuam no máximo de 20 km). Vale o motorista livre **mais próximo pelas vias (OSRM Table)**, inclusive de cidade vizinha dentro do raio; sem OSRM, ordem por linha reta. Motorista além de 20 km/região distante nunca entra na fila. A corrida guarda `call_round`, fonte da distância (`osrm_vias`/`fallback_linha_reta`) e distância do motorista chamado.
- Cada motorista tem **15 segundos** para aceitar; não aceitou no tempo, passa ao próximo mais próximo. O ciclo dura **até 90 segundos**; se ninguém aceitar (ou a fila acabar antes), **a fila recomeça** recalculada do mais próximo, até alguém aceitar ou o passageiro cancelar.
- **Silenciar não é recusar**: passa ao próximo e volta para quem silenciou dentro do ciclo. **Rejeitar** tira o motorista daquela chamada e passa ao próximo.
- Sem motorista livre **em até 20 km**, a chamada fica **aguardando nesse raio** (`sem_motorista`, já na 2ª rodada) e recomeça sozinha quando um motorista ficar online/livre dentro de 20 km — nunca é desviada para além do raio. Servidor confere prazos a cada 1s; tela do motorista mostra segundos restantes. Cidade de origem da corrida/agendamento e cidade atual do motorista (pelo GPS) ficam gravadas (`origin_city/origin_uf/origin_city_code`, `current_city/current_uf/current_city_code`).

## Otimização e sincronização em tempo real (30/12/2026)

- **Data/hora única do servidor/banco**: UTC no banco, exibição **America/Sao_Paulo**; `server_time`, `server_time_ms`, `server_date_br`, `server_time_br`, `timezone` e `db_time` no `/api/health`. Aparelho sincroniza a cada 30s compensando latência e ao voltar à tela/recuperar internet.
- **Tempo real**: passageiro 1,5s; motorista procura chamada 2s e GPS 10s; acompanhamento 3s; chat 2s; disponibilidade/Gestão/agendamentos 10s; tela oculta pausa e retoma.
- **Servidor/banco**: SQLite WAL, cache maior, índices; arquivos em memória com ETag/gzip; API `no-store`; backup Neon importante ~800ms e GPS agrupado em 15s.

## Site institucional — /site (30/12/2026)

- Rota **`/site`** (e `/site/`) serve `public/site.html`: página institucional profissional da **Up Top Brasil**, com a **logo oficial** (`/logo.png`, com **URBAN** pequeno dentro da logo, abaixo de TOP, desenho preservado) bem visível no **topo, na abertura e no rodapé**, fundo preto, passageiro em branco e motorista em azul.
- Galeria com 4 imagens geradas e renomeadas: `public/familia-viajando.webp` (família saindo para viajar), `public/mulher-celular.webp` (mulher segurando o celular, tela não invertida, pedindo corrida), `public/carro-chegando.webp` (carro chegando perto da passageira, com o **selinho oficial** `/logo.png` sobreposto no site, sem redesenho) e `public/motorista-cliente.webp` (motorista atendendo o cliente), servidas pelo servidor como `image/webp`.
- Foco em **passageiro e motorista** (como funciona, categorias sem valores, mapa de todo o Brasil, pedir em qualquer lugar do Brasil, busca/disponibilidade por cidade/estado (no aplicativo do passageiro, a área “Confira se tem serviço disponível na cidade” foi tirada da tela e o código fica salvo/oculto no sistema, sem mostrar nem após o destino; a busca continua no site), GPS obrigatório, rodadas 15/20 km ordenadas pelas vias (OSRM)/código IBGE quando possível, SEO de mobilidade urbana/tecnologia/entrega/renda extra/viagens particulares/família — “Quer uma viagem particular? Chame a Up Top. Faça já a cotação…” — meta description/OpenGraph/canonical/JSON-LD, `/robots.txt`, `/sitemap.xml` e contato para todo o Brasil); **Up Food, Up Shopping e Up Delivery aparecem como indisponíveis por enquanto; em Negócios, só o Parceiro Up Top está liberado**.
- **Link público de acesso visível e copiável** na página e no rodapé: **https://up-top-brasil.onrender.com/**, com campo somente leitura para selecionar, botões **Copiar link**, **Compartilhar** e **Abrir o aplicativo**, além de atalhos `/passageiro` e `/motorista`; a raiz continua sendo o aplicativo, sem quebra.
- **Central de Atendimento (49) 99996-9277** com ligação, WhatsApp e e-mail visível **contatouptopbrasil@gmail.com** (`mailto:`). Sem nome do proprietário, sem menção a IA e sem valores/porcentagens na página.


## Login e cadastro no meio da tela (30/12/2026)

- Áreas de **login, senha e cadastro** (tela inicial de serviços, passageiro, motorista, Up Food/Comércio/Shopping, Gestão, criar nova senha e taxa de cadastro) ficam **sempre centralizadas no meio da tela**, não no topo — no celular e no computador.
- Com o **teclado aberto**, a altura usa a área visível real (`visualViewport`/`100dvh`) e o campo focado rola para o centro do que se vê. Formulário maior que a tela (ex.: cadastro completo do motorista) rola normalmente, sem cortar o começo. Painel da Gestão já logado mantém a largura ampla.
- **Logo de publicação**: URBAN pequeno somente **dentro** da logo pública (`/logo.png`, abaixo de TOP), usada no **site e na tela inicial**; **dentro do aplicativo** a logo é só **UP TOP, sem URBAN** (`/logo-app.png`, original sem redesenho: mapas, login do motorista e taxa de cadastro). Sem URBAN externo duplicado.

## Baixar / instalar aplicativo web — PWA (30/12/2026)

- Botão **“⬇ Baixar / instalar aplicativo”** no **site** (`/site`, abertura, caixa do link público e rodapé) e na **tela inicial do link público/app** (`/`).
- Aplicativo web instalável (**PWA**) para **Android, iPhone/iPad e computador**, sem loja de aplicativos: `public/manifest.webmanifest` (`display: standalone`, início `/?source=pwa`, escopo `/`, tema/fundo preto, atalhos Passageiro/Motorista) e ícones gerados da **logo pública com URBAN** (`/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, `/apple-touch-icon.png`). Dentro do aplicativo, a logo interna continua só UP TOP (`/logo-app.png`).
- `public/pwa-install.js`: quando o navegador oferece o convite oficial (`beforeinstallprompt`), o botão abre a instalação; quando não oferece, mostra instruções simples — Android: menu ⋮ → “Instalar aplicativo”/“Adicionar à tela inicial”; iPhone/iPad: Compartilhar → “Adicionar à Tela de Início”; computador: ícone de instalar na barra de endereço/menu do navegador. Se já estiver instalado/aberto como aplicativo, o botão mostra **“✓ Aplicativo instalado”**.
- `public/service-worker.js` seguro: só GET do próprio site, páginas e arquivos estáticos **rede primeiro** (atualização/login/chamada sempre atuais), cache apenas como reserva da casca se a rede falhar. **Nunca** guarda `/api/`, login, chamada, GPS, POST ou mapas/externos. Servidor entrega manifesto como `application/manifest+json` e service worker com `Cache-Control: no-store` + `Service-Worker-Allowed: /`.
- Limite honesto: instalar depende do navegador/aparelho e de HTTPS no link público; no iPhone não existe convite automático, por isso o passo a passo aparece. Não é APK/AAB de loja.

## Parceiro Up Top liberado em Negócios (30/12/2026)

- Verificado: **Negócios estava bloqueando o Parceiro** (resumo e `choosePartner()` mostravam indisponível). Correção: **só o Parceiro Up Top foi liberado** — tela inicial **Negócios → Parceiro Up Top — ativar cadastro ou entrar**, menu de serviços **Negócios — Parceiro Up Top** e rotas `/negocios` ou `/parceiro` abrem a ativação/login do parceiro.
- **Up Food, Up Shopping e Up Delivery continuam indisponíveis** com “Indisponível por enquanto para essa região.”, inclusive pelos botões de lojista em Negócios; código/dados seguem salvos.
- Fluxo de aprovação preservado: a **Gestão 0001 cadastra/aprova** o parceiro (marca/logo próprios, dono, cidade, login, celular/e-mail, código de proteção), gerando **código de convite** e **chave de integração**. O dono do outro aplicativo ativa com o convite, cria a própria senha e entra como Gestor/Cidade; depois entra pelo login/senha.
- **Base separada e sincronizada**: motoristas do parceiro ficam na base dele no mesmo servidor; integração por `x-partner-key` para localização, chamadas e gestão da viagem, sem expor a chave no aplicativo. Gestão pode adicionar/tirar motorista da base, gerar novo convite/chave, revogar e reativar.

## Destino por microfone/voz + mapa sincronizado em todo o Brasil (30/12/2026)

- Na área **“Para onde vai?”**, o campo **“Digite seu destino”** ganhou **botão de microfone** dentro do campo. Ao tocar, o celular/navegador pede a **permissão do sistema**; a pessoa fala em **português (`pt-BR`)**, a transcrição parcial e final preenche o campo e abre as **sugestões instantâneas** ao falar, do mesmo jeito que ao digitar. Tocar de novo para de ouvir; botão fica vermelho/pulsando enquanto ouve.
- Limpeza simples da fala: frases como “quero ir para…”, “me leva para…” e “destino…” são retiradas antes de pesquisar. Se o navegador não tiver pesquisa por voz, o microfone for negado/não encontrado, não houver fala ou a conexão falhar, aparece aviso simples e o **fallback é digitar o destino** no mesmo campo.
- **Mapa sincronizado instantâneo:** cada sugestão de voz/texto vira **pino numerado clicável** no mapa (Mapa, Satélite, 3D e Google Maps quando configurado), com o mesmo número da lista. O mapa **abre/enquadra as localizações encontradas** junto da posição GPS; passar o dedo/mouse, focar ou usar setas destaca o pino correspondente, e tocar no pino escolhe aquele destino.
- **Todo o país:** a busca roda ao mesmo tempo **perto do GPS** e **nacional, sem trava de cidade/estado/região** (servidor Photon perto + Photon Brasil; fallback Nominatim `countrycodes=br`; cliente direto também perto + nacional). Resultados são deduplicados e ordenados por correspondência do texto e proximidade, para destino distante exato aparecer sem ficar preso à região atual.
- PWA instalável e Parceiro Up Top liberado foram preservados.


## Sincronização aplicativo + site + sistema (30/12/2026)

- **Mesmo servidor e mesmo banco:** aplicativo (`/`), site (`/site`), Parceiro (`/parceiro`) e APIs rodam no mesmo serviço Render e leem/escrevem no mesmo banco (SQLite local; Postgres/Neon via `DATABASE_URL` em produção). Não há cópia separada de cadastros, motoristas, parceiros ou disponibilidade.
- **Fonte única pública:** `GET /api/public/config` entrega marca, link público, site, logo pública com URBAN (`/logo.png`), logo interna só UP TOP (`/logo-app.png`), Central de Atendimento `(49) 99996-9277` + `contatouptopbrasil@gmail.com`, serviços disponíveis/indisponíveis, rodadas 15/20 km, API de disponibilidade, cadastro inicial do motorista e baixar/instalar aplicativo. Site e aplicativo buscam essa configuração ao abrir; valores estáticos são só reserva para SEO/sem JavaScript.
- **Disponibilidade real:** busca do site e código oculto do aplicativo usam a mesma `GET /api/public/availability`, calculada dos motoristas online/aprovados do banco, com rodadas 1ª até 15 km e 2ª até 20 km.
- **Parceiro sincronizado:** site mostra Parceiro Up Top liberado e aponta para `/parceiro`; aplicativo abre a mesma ativação/login; Gestão aprova/gera convite e chave no mesmo banco; base de motoristas do parceiro fica separada e sincronizada. Up Food, Up Shopping e Up Delivery seguem “Indisponível por enquanto para essa região.”, com código/dados salvos.
- **Baixar aplicativo:** botão PWA no site e na tela inicial do aplicativo, mesmo manifesto/ícones da logo pública; instalação depende do navegador/aparelho e não é APK/AAB de loja.
- Correção de auditoria: a busca de cidade do site estava dentro do bloco JSON-LD e não executava; foi separada em script próprio e o JSON-LD voltou a ser válido. O site também deixou de dizer que Negócios/Parceiro estava indisponível.

## Mapa 3D enquadrado + tira superior maior (v29, 01/01/2027)

- **3D sem céu azul:** a câmera 3D (`map3dCamera`) ajusta pitch/zoom pelo nível: sem GPS/zoom de país, vista de cima (pitch 0, centro do Brasil); com GPS/rua, pitch 42–48 para ver prédios. Padding superior compensa a tira do topo. Mapa OpenStreetMap e Satélite Esri seguem sem chave; GPS sincronizado passageiro/motorista preservado.
- **Tira superior maior:** logo Up Top (52px) + texto "Up Top" + foto/inicial e **nome da pessoa logada** visíveis no passageiro e no motorista (inclusive online). Taxímetro, sininho, modos Mapa/Satélite/3D e zoom descem para não ficar atrás da tira.
- Cache PWA subiu para **v29** (`up-top-pwa-v29`, `20270101-v29`).

## Mapa leve (v30, 01/01/2027)

- **Só o modo usado carrega:** abertura conecta só no OpenStreetMap; Satélite (Esri) e 3D (MapLibre/OpenFreeMap) só conectam/carregam ao tocar neles. Mapa, Satélite e 3D continuam os três disponíveis, sem chave.
- **3D sob demanda e único:** biblioteca/estilo 3D só ao abrir o 3D e só uma instância 3D viva por vez (passageiro/motorista/Gestão/Shopping não acumulam WebGL).
- **Tiles em cache:** tiles Mapa/Satélite reutilizados em memória (LRU 180, fora da tela sai do DOM) e no service worker (`up-top-tiles-v30`, cache-first, teto ~240); só os tiles da tela são pedidos, sem anel extra. Satélite leve: rótulos só do zoom 11 para cima e sempre preguiçosos.
- **Menos redesenho no GPS:** desenho agrupado (mín. 120 ms), GPS só redesenha ao mover ≥4 m ou a cada 1,5 s (taxímetro segue recebendo cada posição), UI de GPS e última posição sem reescrever a cada fix; resize/orientação só redesenha a tela visível.
- **Opções horizontais transparentes:** Mapa/Satélite/3D lado a lado (nunca verticais), logo abaixo da tira logo/nome no passageiro e no motorista, com fundo transparente (sem faixa branca); taxímetro/sininho do motorista descem para não sobrepor.
- Cache PWA subiu para **v30** (`up-top-pwa-v30`, `20270101-v30`).

## Motorista tela cheia escura (v31, 01/01/2027)

- **Modelo do print, identidade própria:** mapa do motorista escuro em tela cheia (modo Mapa OpenStreetMap com escurecimento visual no aparelho; Satélite Esri e 3D MapLibre/OpenFreeMap preservados, sem chave), sem marca, logo ou texto de outro aplicativo.
- **Topo:** botão de menu (☰) no canto esquerdo, tira maior com logo **Up Top Brasil** + foto/inicial e nome da pessoa logada, opções Mapa/Satélite/3D horizontais com fundo transparente logo abaixo da tira e pílula de ganhos/taxímetro no topo.
- **Lateral direita:** alvo de localização (◎), botão de camadas (alterna Mapa/Satélite/3D), sininho de notificações e zoom, em botões escuros sobre o mapa.
- **Pendências:** cartão inferior com contagem real (taxa de cadastro, aprovação de cadastro/veículo e chave Pix quando faltarem); sem pendência, mostra fundo de garantia e apoio jurídico Up Top Brasil. Some quando o motorista está online, para a tela de corrida ficar limpa.
- **Conectar/online inferior:** folha inferior escura com estado (offline/online), botão grande **INICIAR** (offline) que vira **PARAR** verde (online) e atalhos laterais de opções e minhas corridas/chat. Taxímetro só conta após o passageiro entrar e o motorista tocar Iniciar viagem; GPS sincronizado passageiro/motorista preservado.
- **Passageiro no mesmo modelo:** mapa escuro em tela cheia, menu no canto esquerdo, tira logo **Up Top Brasil** + nome, opções horizontais transparentes, alvo/camadas/zoom na lateral direita e cartão de destino escuro. Mapa escuro é o padrão leve; 3D e Satélite só carregam ao tocar (Satélite mantido sob demanda, sem pesar na abertura).
- **Rota verde BR-282:** a linha da rota é verde viva (`#00e676`) com contorno escuro sobre a via, sólida (sem tracejado), no Mapa/Satélite e no 3D; a geometria segue as vias (OSRM, com cache no aparelho) e cai para linha reta só se a rota não responder.
- Cache PWA subiu para **v31** (`up-top-pwa-v31`, `20270101-v31`, tiles `up-top-tiles-v31`).

## Carros próximos no mapa do passageiro (v32, 01/01/2027)

- **Carros nas vias próximas:** o mapa escuro do passageiro mostra os motoristas online/livres próximos como carrinhos vistos de cima, orientados pela direção (heading), no Mapa, Satélite e 3D, atualizando a cada 5 segundos a partir do mesmo servidor/banco.
- **Privacidade:** só passageiro logado com GPS recebe posição **aproximada** (arredondada, ~100 m) e orientação arredondada; sem nome, placa, telefone, CPF ou matrícula. A disponibilidade pública do site continua sem posição.
- Cache PWA subiu para **v32** (`up-top-pwa-v32`, `20270101-v32`, tiles `up-top-tiles-v32`).

## Mapa aberto da Gestão por região (v33, 01/01/2027)

- **Mapa aberto no topo da Gestão:** logo após o resumo, sem precisar abrir tirinha — o administrador vê os veículos online em carrinhos em miniatura (vistos de cima, orientados pela direção) no Mapa, Satélite e 3D, sincronizados com o banco/servidor a cada 5 segundos (mesma fonte do monitoramento).
- **Filtros hierarquia Brasil › estado › cidade:** botões de região com contagem (Brasil todo, cada estado com veículos e cada cidade com veículos/livres) filtram o mapa e a lista; a região é a cidade/UF **atual do GPS** do motorista. Tocar num carrinho filtra pela cidade dele. O zoom acompanha o filtro (cidade perto, Brasil amplo).
- Cache PWA subiu para **v33** (`up-top-pwa-v33`, `20270101-v33`, tiles `up-top-tiles-v33`).

## Proteção banco-servidor, sincronização sempre (v34, 01/01/2027)

- **Não trava:** a proteção é só **não desconectar** banco e servidor.
  Cadastros, login e corridas **nunca são bloqueados** por falta de banco
  externo e não há página de manutenção travando o uso.
- **Sincronização sempre:** com `DATABASE_URL` (Neon), o servidor restaura
  ao subir, salva após alterações (debounce curto), a cada 60s e ao
  encerrar; se uma sincronização falhar, tenta de novo automaticamente
  (30s) sem derrubar o serviço.
- **Alerta sem expor segredo:** `/api/health` traz `alert` e
  `persistence.status` (`sincronizado`, `alerta_sem_banco_externo` ou
  `alerta_erro_sincronizacao`), `database_url_configured` (só sim/não,
  nunca o valor), `disconnect_protection: true`, `sync_always: true` e
  `registrations_blocked: false`. Em produção sem `DATABASE_URL`, o log
  do servidor também alerta na subida.
- Cache PWA subiu para **v34** (`up-top-pwa-v36`, `20270101-v36`, tiles
  `up-top-tiles-v36`).

### ⛔ PROIBIDO remover a DATABASE_URL

**Nunca remover, renomear ou esvaziar a variável `DATABASE_URL`** no
Render (Environment) em produção. Ela é a ligação banco-servidor: sem
ela, cadastros/cashback/ganhos/Gestão ficam em disco temporário e podem
zerar em deploy/reinício. Nenhum deploy, limpeza de variáveis ou
"otimização" autoriza mexer nela. O valor é segredo: nunca colar na
conversa, em arquivo do repositório ou em print.

### Checklist de deploy (toda publicação)

1. Antes: conferir no Render → Environment que `DATABASE_URL` existe
   (só a presença, sem abrir/expor o valor) e `DB_PATH=/tmp/uptop.db`.
2. Publicar os arquivos no GitHub (`main`) e Manual Deploy gratuito no
   Render, mesmo link, sem pagar e **sem tocar em variáveis**.
3. Depois: abrir `/api/health` e confirmar `alert: false`,
   `persistence.mode: "postgres"`, `persistent: true`,
   `database_url_configured: true`, `status: "sincronizado"`.
4. Se `alert: true` / `alerta_sem_banco_externo`: religar a
   `DATABASE_URL` (Neon, projeto `up-top-brasil`, branch `production`)
   no Render → Environment → Save/rebuild/deploy e repetir o passo 3.
   Não apagar dados nem resetar o banco.
5. Conferir no link público: inicial, `/site`, passageiro e motorista
   abrindo; login/cadastro continuam liberados durante o alerta.

## v35 — botões respondem visivelmente
- Up Food no passageiro e na tela inicial responde com aviso visível na tela (sem depender de alerta do navegador): “Indisponível por enquanto para essa região.”
- Negócios na tela inicial abre as opções; segmentos indisponíveis mostram o mesmo aviso visível e Parceiro Up Top continua liberado.

## v36 — tela de ativar localização Up Top Brasil
- Antes do mapa do passageiro e do motorista, se a permissão de localização
  estiver pendente ou negada, aparece tela própria Up Top Brasil (fundo
  preto, logo oficial, ilustração simples de mapa/rota/pino/carrinho feita
  para o app — sem copiar arte nem texto de outro aplicativo) com os botões
  **Ativar localização** e **Talvez mais tarde**.
- Permissão já concedida entra direto no mapa e sincroniza o GPS
  (`watchPosition`, disponibilidade do passageiro e status do motorista).
  "Ativar localização" pede a permissão do sistema no toque; ao conceder,
  a tela some, o mapa centraliza e o GPS segue sincronizado. Se negada,
  pede de novo direto ao sistema no toque, sem mandar para as configurações.
- "Talvez mais tarde" libera o mapa nesta sessão sem travar
  cadastro/login/corrida; o botão Ligar localização/GPS continua na tela e
  reabre esta tela. Cache PWA v36 (`up-top-pwa-v36`, `20270101-v36`, tiles
  `up-top-tiles-v36`).

## v37 — tela de telefone Up Top Brasil
- Ao tocar **Cadastre-se/Entrar** (ou abrir `/passageiro`/`/motorista`) sem
  estar logado neste aparelho, aparece primeiro a tela própria Up Top Brasil
  de telefone: fundo preto, logo oficial, voltar, **“Insira o número de
  telefone”**, código **+55**, campo grande formatado (`49 99999 9999`) com
  botão limpar (×), aceite dos **Termos de Uso** e da **Política de
  Privacidade** (textos abrem na própria tela, sem perder o número) e botão
  **Próximo** (só libera com telefone válido e aceite marcado; o aceite fica
  salvo neste aparelho). Sem copiar arte nem marca de outro aplicativo.
- Integração sem quebrar os fluxos: o telefone preenche os formulários que já
  existiam. Passageiro no cadastro continua com nome + CPF + celular; no
  login, o Próximo tenta entrar pelo telefone e, se não encontrar, mostra o
  formulário atual para entrar com **CPF** ou fazer o primeiro cadastro.
  Motorista no cadastro recebe o telefone preenchido e continua com
  documentos/senha; no login, o telefone vira o login e o foco vai para a
  **senha**. Quem já está logado neste aparelho entra direto, sem a tela.
- Cache PWA v37 (`up-top-pwa-v37`, `20270101-v37`, tiles
  `up-top-tiles-v37`).


## v38 — Google Maps configurável + 3D com ruas visíveis
- Correção do print de 01/01/2027 (3D escuro, só uma faixa de mapa no topo):
  canvas do 3D forçado a ocupar toda a tela, inclinação menor, sem
  deslocamento da câmera, conferência de que pintou (senão tenta outro
  estilo e, se falhar, volta ao **Mapa**) e estilo escuro próprio com
  **ruas claras e largas**, rodovias amarelas, água/verde distinguíveis,
  prédios visíveis e nomes com contorno legível. Vale para passageiro,
  motorista, Shopping e Gestão.
- **Google Maps preparado, sem ativar cobrança:** com chave configurada,
  **Mapa** (ruas Google em tema escuro), **Satélite** (híbrido Google com
  nomes) e **3D** (Google inclinado; com Map ID vetorial, prédios 3D) usam
  o Google em passageiro, motorista, Shopping e Gestão, mantendo carrinhos,
  rota verde, marcadores e GPS sincronizados. Sem chave, com Google
  desligado ou se o Google recusar/falhar, o **mapa atual**
  (OpenStreetMap/Esri/MapLibre) assume na hora, sem travar o aplicativo.
- Chave configurável de dois jeitos, nunca no repositório/conversa/log:
  1. **Gestão 0001 → Google Maps**: colar a chave (e Map ID opcional),
     confirmar a senha atual e salvar; depois ela não é mostrada de novo.
  2. **Ambiente do servidor**: `GOOGLE_MAPS_API_KEY` e, opcional,
     `GOOGLE_MAPS_MAP_ID` (ambiente tem prioridade sobre a Gestão).
  A configuração pública e a visão geral da Gestão mostram só
  configurado/ligado/fonte; a chave só é entregue, sem cache, a uma sessão
  logada para carregar a Maps JavaScript API no navegador.
- Antes de usar: no Google Cloud, restringir a chave por **domínio do
  aplicativo (HTTP referrer)** e só às APIs necessárias (Maps JavaScript
  API; Map ID vetorial se quiser prédios 3D). Cadastrar cartão e ativar
  faturamento é **manual do responsável** no Google — salvar a chave no
  aplicativo não ativa cobrança nenhuma.
- Cache PWA v38 (`up-top-pwa-v38`, `20270101-v38`, tiles
  `up-top-tiles-v38`).

## v39 — Mapbox no lugar do Google + Gestão com carrinhos por região
- **Google cancelado:** removida a integração Google Maps da v38 (sem
  `GOOGLE_MAPS_API_KEY`, sem Maps JavaScript API). O mapa escolhido é o
  **Mapbox**.
- Com token público configurado, **Mapa** (Mapbox Dark), **Satélite**
  (Mapbox Satellite Streets, com nomes) e **3D** (Mapbox Standard inclinado,
  prédios/objetos 3D e terreno) usam o Mapbox em **passageiro, motorista,
  Shopping e Gestão**, mantendo carrinhos em miniatura orientados, rota
  verde pelas vias, marcadores, GPS sincronizado e, na Gestão, o mapa aberto
  com **carrinhos online filtrados por Brasil/estado/cidade** (tocar no
  carrinho filtra a cidade dele).
- Sem token, com Mapbox desligado ou se o Mapbox recusar/falhar (token,
  estilo, WebGL, tempo esgotado ou tela não pintada), o **mapa atual**
  (OpenStreetMap/Esri/MapLibre, com o 3D de ruas claras da v38) assume na
  hora com aviso visível, sem travar cadastro, login ou corrida.
- Token configurável de dois jeitos, nunca no repositório/conversa/log:
  1. **Gestão 0001 → Mapbox**: colar o **token público (`pk.`)** e, opcional,
     um estilo `mapbox://styles/usuario/estilo`, confirmar a senha atual e
     salvar; depois o token não é mostrado de novo. Token secreto (`sk.`)
     é recusado.
  2. **Ambiente do servidor**: `MAPBOX_ACCESS_TOKEN` e, opcional,
     `MAPBOX_STYLE_URL` (ambiente tem prioridade sobre a Gestão).
  A configuração pública e a visão geral da Gestão mostram só
  configurado/ligado/fonte; o token só é entregue, sem cache, a uma sessão
  logada para carregar o Mapbox GL JS no navegador.
- Antes de usar: no Mapbox, restringir o token público por **URL/domínio do
  aplicativo** e acompanhar uso/limites (50 mil carregamentos web grátis/mês
  no plano atual pesquisado; acima disso pode cobrar). Conta, cartão e
  limites são **manuais do responsável** no Mapbox — salvar o token no
  aplicativo não ativa cobrança nenhuma.
- Cache PWA v39 (`up-top-pwa-v39`, `20270101-v39`, tiles
  `up-top-tiles-v39`).

## v40 — Mapbox dia/noite automático
- **Mapa**: claro de dia (`mapbox://styles/mapbox/streets-v12`) e escuro à
  noite (`mapbox://styles/mapbox/dark-v11`), trocando sozinho pelo sol no
  GPS (`mapNightNow`, aproximação NOAA sem API/chave; sem GPS, noite das
  18h às 6h no relógio do aparelho). Vale para passageiro, motorista,
  Shopping e Gestão; o rótulo mostra “Mapa dia”/“Mapa noite”.
- **3D**: Mapbox Standard com `lightPreset` `day` de dia e `night` à noite
  (antes era sempre `dusk`), mantendo prédios/objetos 3D e terreno.
- **Satélite**: igual dia e noite (Satellite Streets com nomes).
- A troca é conferida a cada minuto e redesenha só as telas visíveis, sem
  recarregar a página, sem perder rota verde, carrinhos, GPS ou taxímetro;
  a instância Mapbox é refeita só quando modo/estilo/período mudam.
- Estilo personalizado salvo na Gestão continua substituindo o Mapa padrão
  (nesse caso o dia/noite automático do Mapa fica por conta do estilo).
  Sem token/desligado/falha, o mapa atual de reserva segue como na v39.
- Cache PWA v40 (`up-top-pwa-v40`, `20270101-v40`, tiles
  `up-top-tiles-v40`).

## v41 — Gestão pelos 5 toques após a tela de telefone
- Corrige o acesso oculto à Gestão depois da v37: na tela **Insira o número
  de telefone** do fluxo **Motorista**, tocar **5 vezes no logo** abre a
  Gestão (login + senha, matrícula 0001), igual ao logo da tela de login do
  motorista. Antes a tela de telefone ficava por cima e o logo dela não
  contava os toques, então a Gestão não abria por esse caminho.
- No fluxo do passageiro os toques no logo não contam; o contador zera ao
  abrir a tela de telefone e ao voltar dela. Nenhuma regra de login, senha,
  cadastro ou banco foi alterada.
- Cache PWA v41 (`up-top-pwa-v41`, `20270101-v41`, tiles
  `up-top-tiles-v41`).

## v42 — Matrícula sequencial e trava do repasse

- Matrícula do motorista automática e sequencial (ex.: motorista 2, próximo 3), nunca reutilizada; motorista sem matrícula recebe a próxima da sequência. Pendentes na Gestão listados pela matrícula, em ordem.
- Repasse diário: vence às 10h do dia seguinte, tolerância para regularizar até 12h (meio-dia, ainda trabalha); depois das 12h sem pagar, trava total (offline, sem chamadas) até pagar. Serviço já aceito/em andamento não é interrompido.
- Painel de aprovação na Gestão: pendentes em ordem de matrícula, com **Abrir documentação** (CNH, veículo, mídia, Pix e pendências) antes de aprovar.

## v43 — Mapbox modelo completo + destino digitável igual ao Mapbox

- Com token público configurado, passageiro, motorista, Shopping e Gestão
  usam o **Mapbox GL JS** nos modos Mapa/Satélite/3D, com dia/noite
  automático, prédios/objetos e terreno no 3D, carrinhos em miniatura
  orientados, rota verde, GPS sincronizado e Gestão com carrinhos online
  por Brasil/estado/cidade.
- Controles originais do Mapbox em português: navegação com zoom e
  bússola/inclinação, localização do aparelho (passageiro/motorista),
  tela cheia, escala métrica, logo e atribuição compacta. Arrastar,
  girar, inclinar, zoom por toque/roda/teclado e clique duplo ficam
  ligados; na Gestão, arrastar/zoom manual é preservado entre as
  atualizações de 5 segundos.
- **Destino digitável igual ao Mapbox** com **Search Box API**:
  - passageiro: campo **“Para onde você vai?”**, lupa, botão limpar,
    sugestões com ícone/categoria, nome, endereço/contexto, distância e
    atribuição © Mapbox; sem microfone;
  - motorista: mesmo campo/lista no **Editar corrida — colocar/alterar
    destino**, só para o motorista da corrida aceita/em viagem;
  - Gestão: mesmo campo/lista no mapa aberto, centralizando com pino sem
    apagar carrinhos, filtros de região ou escopo do gestor.
- Busca em português (`language=pt`), restrita ao Brasil (`country=BR`),
  com proximidade do GPS ou do centro do mapa da Gestão, tipos de ponto
  comercial, endereço, rua, bairro, localidade, cidade, distrito, CEP e
  região. Cada campo usa sessão UUID própria; sugestão e retrieve usam a
  mesma sessão, e a coordenada só é buscada ao escolher o local.
- Resultado Mapbox **não entra em cache local nem em destinos recentes**
  do aparelho. Sem token, desligado ou se o Mapbox falhar, a busca volta
  para Photon/Nominatim e o mapa volta para OpenStreetMap/Esri/MapLibre,
  sem travar cadastro, login, chamada, Editar corrida ou Gestão.
- **Taxímetro sempre no topo** da tela do motorista: pílula fixa no topo
  centro, acima do mapa; logo/nome, Mapa/Satélite/3D e demais controles
  descem para não ficar embaixo dele. A regra financeira não muda:
  taxímetro zerado no aceite/caminho até o passageiro e só conta depois
  que o passageiro entra e o motorista toca **Iniciar viagem**.
- Ressalva de uso/custo: Search Box é serviço do Mapbox e pode contar
  uso/cobrança conforme a conta e os limites do plano; salvar o token no
  aplicativo não adiciona cartão nem ativa cobrança por si só. Antes de
  uso amplo, restringir o token público por URL/domínio e acompanhar o
  uso. Resultados temporários do Mapbox não devem ser tratados como base
  própria permanente; por isso não são cacheados no aparelho.
- **Tarifas atualizadas:** Up Economic **R$ 11,99** e Up Executive
  **R$ 14,90**, base até 2 km; km extra permanece R$ 3,20/km no
  Economic e R$ 3,80/km no Executive. Moto e Viagem não mudam. A
  migração `fares_version=3` atualiza o banco já publicado uma vez,
  preservando demais configurações.
- **Zerar fictícios na Gestão 0001:** seção segura mostra quantos
  motoristas com a palavra **TESTE** no nome existem (fora de parceiro),
  matrículas, fechamentos/inadimplências e taxas fictícias pendentes.
  Com confirmação e senha atual, apaga em uma transação esses
  motoristas e seus fechamentos, taxas, corridas/pedidos, sessões e
  aparelhos. Motorista real sem TESTE no nome nunca é selecionado; se
  algum fictício estiver online ou em serviço ativo, nada é apagado.
  Matrículas removidas não são reutilizadas.
- Cache PWA v43 (`up-top-pwa-v43`, `20270101-v43`, tiles
  `up-top-tiles-v43`).


## v44 — Localização: toque pede a permissão do sistema na hora

- Tocar em **Ligar localização / Permitir localização** (passageiro e
  motorista), no alvo ◎ do mapa ou em **Ativar localização** chama
  `navigator.geolocation.getCurrentPosition` de forma síncrona, no mesmo
  toque e antes de qualquer espera/`permissions.query`, para o Android e
  o iOS mostrarem na hora a **mensagem de permissão do sistema** na
  própria tela. O cliente escolhe **Permitir** ali, sem abrir as
  configurações do celular.
- Toque da pessoa nunca reaproveita pedido silencioso anterior nem
  posição guardada (`maximumAge: 0`): cada toque pede de novo ao sistema.
  Antes, a faixa de localização só abria a tela intermediária e um pedido
  silencioso em andamento podia segurar o toque sem mostrar a mensagem.
- Se o celular recusar, aparece a tela **Ativar localização** com o aviso
  “Toque em Ativar localização e escolha Permitir na mensagem do
  celular.” — sem instrução de ir às configurações. Ressalva honesta: se
  a pessoa já tiver negado de forma permanente, alguns navegadores não
  mostram a mensagem de novo; o aplicativo continua pedindo ao sistema a
  cada toque, mas não consegue forçar a caixa do sistema.
- Mensagem do passageiro na tela aprovada (logo, carrinho, pino e mapa
  em grade sem mudança): “Com o GPS ligado, encontraremos o motorista
  perto de você. Por favor, não saia do seu ponto de embarque.”
- Cache PWA v44 (`up-top-pwa-v44`, `20270101-v44`, tiles
  `up-top-tiles-v44`).

## v45 — Um mapa só: Mapbox sem outro mapa atrás

- Causa corrigida: o status do Mapbox chegava depois do primeiro desenho
  (configuração pública assíncrona) e nada redesenhava, então o mapa plano
  OpenStreetMap/Esri já montado ficava na tela e o Mapbox não aparecia;
  desenhos concorrentes durante a criação do Mapbox também podiam chamar
  rota/marcadores antes do estilo carregar, derrubar o Mapbox na sessão e
  voltar ao mapa plano.
- Agora cada tela (passageiro, motorista, Shopping e Gestão) tem **um
  mapa só**: com token válido, só o Mapbox renderiza Mapa/Satélite/3D e os
  tiles/pinos planos são desmontados; `renderFlatMap` nem monta com Mapbox
  ativo. Fallback OpenStreetMap/Esri/MapLibre só entra se o Mapbox estiver
  realmente indisponível/falhar, **substituindo** (destruindo a instância
  anterior e limpando o container), nunca sobrepondo.
- Sincronização do Mapbox serializada por container (pedido novo durante a
  criação vira o próximo desenho, sem concorrência); erro de tile/fonte não
  derruba mais o Mapbox — só recusa de token/estilo (401/403); sucesso por
  `load` ou `style.load`; falha permite nova tentativa após 45s ou ao
  trocar de modo. Ao saber do token (config pública ou bootstrap da sessão
  logada), as telas visíveis redesenham na hora.
- Preservados: tela de localização aprovada e mensagem GPS, permissão do
  sistema v44, destino Search Box, taxímetro no topo, tarifas
  Econômico R$ 11,99 / Executivo R$ 14,90 e zerar fictícios na Gestão.
- Cache PWA v45 (`up-top-pwa-v45`, `20270101-v45`, tiles
  `up-top-tiles-v45`).

## v46 — Carrinhos online em miniatura azul Up Top no mapa

- Pedido de Cleilton (01/01/2027 09:26, cor reforçada às 09:28): os carros
  online aparecem como **carrinho em miniatura AZUL Up Top bem visível nas
  vias** — desenho próprio tipo emoji/visto de cima, corpo azul `#1683ff`,
  vidros claros e contorno escuro (ideia da referência que ele mandou; sem
  copiar marca/identidade de outro aplicativo).
- Mesmo marcador no **passageiro** (carros próximos e motorista a caminho) e
  na **Gestão por região**, em **Mapbox (Mapa/Satélite/3D), fallback plano e
  3D reserva**, dia e noite: **sem bolinha/círculo ao redor** (pedido de
  Cleilton às 09:30), só o carrinho azul menor direto no mapa (24px;
  moto/entrega azul 20px), com contorno escuro e sombra leve para enxergar
  à noite.
- Carrinho azul sempre em pé e legível; a **direção (heading)** vai numa setinha
  verde discreta ao redor do carrinho, sem virar o carrinho de cabeça para baixo.
- Um marcador só por veículo (mesmo elemento nos três renderizadores);
  v45 (mapa único/Mapbox), Search Box, taxímetro no topo, tarifas, zerar
  fictícios e tela de localização aprovada preservados.
- Cache PWA v46 (`up-top-pwa-v46`, `20270101-v46`, tiles
  `up-top-tiles-v46`).

## v47 — Inspeção severa: P0 corrigidos, rede otimizada, mapa limpo (01/01/2027)

- **Banco snapshot**: geração monotônica; restauração valida integridade e
  grava via temporário+rename; backup só com geração maior (condicional no
  Postgres) e `dirty` só limpa após sucesso. Se a restauração falhar com
  `DATABASE_URL`, backup fica bloqueado para nunca sobrescrever snapshot bom.
  Health em alerta responde **503 `ok:false`** (normal: 200 `ok:true`).
- **Rede Wi-Fi ↔ dados móveis**: `api()` com timeout (AbortController),
  retry só GET/idempotente com backoff, `client_request_id` estável por
  intenção, trava de botões, banner online/offline e ressincronização;
  passageiro/motorista reabrem e recuperam chamada ativa (`myRides`).
  Servidor idempotente (corrida/chat/finish/rate/Pix/fechamento/taxa/pedido)
  e **1 corrida ativa por passageiro**.
- **Finish/rate**: finish só em viagem, repetição não reaplica
  cashback/pontos/fechamento/Pix; `final_km` do cliente ignorado (taxímetro
  do servidor, teto); avaliação só dono/finalizada/uma vez.
- **Segurança/escopo**: XSS (logo parceiro validada, `data-*` sem onclick
  interpolado), `/mine` por escopo sem vazar telefone/Pix/coords,
  rate-limit login/Gestão/convite/cadastro, limite de body JSON,
  device binding sem contorno omitindo header, trocar senha revoga outras
  sessões, token Mapbox só `pk.`.
- **Food/Shopping/Delivery travados também no servidor** (503
  `service_unavailable`, “Indisponível por enquanto para essa região.”),
  sem chamar motorista/entregador e **sem apagar configuração/dados**.
  Trava por serviço/cidade/UF/global em `settings.service_locks`, Gestão
  0001 destrava por cidade/região no futuro (`/api/gestao/service-locks`,
  senha atual). Parceiro liberado pendente de aprovação preservado.
  Reativação de teste local só por env
  `UPTOP_SERVICES_FOOD_SHOPPING_DELIVERY=enabled` (produção não seta).
- **Motorista**: tolerância 10h–12h pode ser chamado, trava só após 12h;
  fechamento de hoje não paga cedo; aprovação manual exige senha atual e
  seta veículo aprovado; aprovação automática exige documentos/OCR
  consistentes; aceitar/iniciar revalidam deadline/aprovação/veículo/
  categoria/taxa e proximidade.
- **Mapa limpo sem Satélite** (só Mapa/3D Mapbox, fallback seguro):
  passageiro com tirinha transparente, logo interna sem URBAN + perfil
  perto (sem texto “Up Top Brasil” ao lado), só três pontinhos verticais à
  direita, destino transparente no rodapé do mapa com sugestões acima e
  teclado sem tapar, carrinhos online próximos azulzinhos menores sem
  bolinha, localização menor azul fundo transparente um só, zoom
  transparente único (sem fundo branco duplicado), controles da direita
  transparentes. Motorista: modelo existente, mapa tela cheia, só logo,
  taxímetro fixo no topo, três pontinhos, zoom transparente e Mapa/3D;
  perfil pelos três pontinhos; INICIAR/PARAR e chamada 15s por motorista
  mais próximo preservados.
- Cache PWA v47 (`up-top-pwa-v47`, `20270101-v47`, tiles
  `up-top-tiles-v47`). Testes incluem chamadas fictícias locais da Igreja
  Assembleia de Deus (São Miguel do Oeste/SC) para destinos na cidade e
  simulação de duplicidade de rede.
- **Fundo de garantia individual**: 5% das corridas do dia vão, no
  fechamento/repasse do dia seguinte, para o saldo individual do próprio
  motorista — nunca pool/grupo/plataforma nem saldo de outro. Extrato do
  motorista mostra saldo, pendente x já destinado; cobertura limitada ao
  saldo individual acumulado.
