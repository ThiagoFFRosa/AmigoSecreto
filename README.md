# Amigo Secreto da Família 2026

Convite natalino em sete cenas, pedidos multimídia e cerimônia de entrega dos presentes. A experiência individual está em `/`, o palco em `/live` e o ensaio independente em `/live/ensaio`.

## Instalação no Windows

Instale Git, Node.js 22.12+ da série 22 ou Node.js 24, FFmpeg e FFprobe. Verifique com `git --version`, `node --version`, `ffmpeg -version` e `ffprobe -version` no PowerShell.

### Instalar e abrir o site

```powershell
git clone https://github.com/ThiagoFFRosa/AmigoSecreto.git
cd AmigoSecreto
npm ci
Copy-Item .env.example .env
```

Se você já está na pasta do projeto, pule o clone e preserve seu `.env` existente. Para abrir o build completo em um único endereço, configure `PUBLIC_ORIGIN=http://127.0.0.1:4190` e `PORT=4190` no `.env`. Depois execute cada comando na ordem indicada.

```powershell
npm run migrate
npm run build
npm start
```

Mantenha o terminal aberto. O [convite](http://127.0.0.1:4190/) e o [painel do organizador](http://127.0.0.1:4190/organizador) abrem no mesmo computador. O [ensaio da cerimônia](http://127.0.0.1:4190/live/ensaio) usa dados fictícios. Para editar o código com atualização automática, use `PUBLIC_ORIGIN=http://localhost:5173`, `PORT=3000` e `npm run dev`.

### Configurar o evento

Em uma instalação nova, cadastre os participantes no painel ou salve um JSON UTF-8 com uma lista de nomes, como `["Alex", "Isa"]`, em `data/local/participants.json` e rode `npm run seed`. Use o diretório indicado em `DATA_DIR` caso tenha alterado o padrão. Preserve a ordem do arquivo quando repetir o seed. O seed apenas cadastra participantes.

```powershell
node --env-file-if-exists=.env --import tsx backend/src/admin.ts organizer:code --confirmar
```

Gere o código somente se precisar de um novo acesso. O comando grava o código em `DATA_DIR/distribution` e encerra as sessões anteriores do organizador. Entre no painel, confira a lista e use **Realizar sorteio** quando estiver pronto. Use **Copiar convite** para enviar o endereço daquele evento junto com o código de cada participante. O endereço local só abre no computador que roda o servidor. Para convidados abrirem de outros aparelhos, use o endereço HTTPS do evento publicado.

### Levar um evento existente para outro computador

1. Na instalação atual, execute `npm run admin -- backup:create` e guarde o arquivo indicado. O backup inclui os participantes, as mídias, o sorteio, os verificadores dos códigos e o andamento da cerimônia.
2. Transfira o backup por um canal privado. Preserve também a chave HMAC original. Se você usa `APP_SECRET`, copie seu valor para o `.env` de destino. Se deixou a variável vazia em desenvolvimento, use o valor do arquivo `.secret` guardado em `DATA_DIR` como `APP_SECRET` no destino.
3. Com o servidor de destino parado, restaure o backup e aplique as migrations. Use um caminho real no lugar de `C:\backups\evento.sqlite`.

```powershell
node --env-file-if-exists=.env --import tsx backend/src/admin.ts backup:restore "C:\backups\evento.sqlite" --confirmar --servidor-parado
npm run migrate
npm run admin -- status
npm start
```

O GitHub contém o código e as instruções. Os nomes do evento, o banco, os convites, os backups e os segredos ficam no armazenamento privado. Para levar o sorteio atual a uma VPS, siga este procedimento de restauração e configure o HTTPS em [Produção em VPS Linux](#produção-em-vps-linux).

## Operação

| Comando após `npm run admin --` | Operação |
| --- | --- |
| `participants:list` | Lista os participantes ativos e seus IDs |
| `participants:add "Nome"` | Adiciona uma pessoa |
| `participants:edit ID "Novo nome"` | Edita o nome antes do sorteio |
| `participants:remove ID --confirmar` | Desativa a pessoa antes do sorteio |
| `codes:generate` ou `messages:export` | Gera somente os códigos faltantes e grava os textos dos convites |
| `codes:rotate ID --confirmar` | Gera um novo convite e revoga as sessões da pessoa |
| `event:configure '{"date":null,"minimum":20,"maximum":50}'` | Atualiza campos do evento e o orçamento |
| `draw:validate` | Verifica se os participantes ativos estão aptos ao sorteio |
| `draw:execute --confirmar` | Realiza o sorteio definitivo |
| `draw:invalidate --confirmar` | Invalida um sorteio que ainda não foi revelado |
| `status` | Mostra contagens de códigos, pedidos e revelações |
| `ceremony:code --confirmar` | Gera ou troca o código exclusivo de apresentador |
| `ceremony:status` | Mostra etapa e contagens das entregas |
| `organizer:code --confirmar` | Gera o código do painel `/organizador` em um arquivo privado e encerra as sessões anteriores do organizador |
| `backup:create` | Salva um snapshot consistente do banco e das mídias |
| `backup:restore ARQUIVO --confirmar --servidor-parado` | Restaura um snapshot após parar a aplicação |

Abra `/organizador` com o código gerado por `organizer:code` para revisar a lista, emitir códigos de convite e confirmar o sorteio. O painel mostra o status do sorteio. Cada resultado é entregue apenas à pessoa autorizada no fluxo de participante.

Além de `date`, `minimum` e `maximum`, o JSON aceita `name`, `welcome`, `audio`, `drawEnabled` e `ceremonyEnabled`. Use uma data ISO 8601 com o fuso explícito `-03:00` para um horário em São Paulo. Os valores são em reais inteiros. Use `null` para limpar a data. A cerimônia começa desabilitada e pode ser habilitada com `{"ceremonyEnabled":true}` quando estiver pronta para uso.

Os arquivos de convites são gravados em `DATA_DIR/distribution` somente na emissão ou rotação. Distribua uma mensagem por vez. Guarde a pasta em local privado com acesso restrito. Para reenviar um convite perdido, rotacione o código da pessoa. O banco guarda verificadores HMAC e as mensagens exportadas não contêm resultados. O projeto não envia mensagens automaticamente.

No palco, **Enter** sorteia a próxima pessoa, dá tempo para o discurso, revela o amigo secreto no próximo avanço e registra a entrega no avanço seguinte. **Espaço** pausa a animação, **F** alterna tela cheia, **M** controla os efeitos e **Esc** abre o menu ou sai da tela cheia. A cerimônia real recupera a etapa salva no servidor. O ensaio usa dados fictícios e é salvo apenas na aba.

## Arquitetura

- O frontend usa React, Vite, TypeScript, Tailwind e React Router. **Glass Surface**, **Blur Text** e **Gradient Text** são os componentes oficiais do [React Bits](https://reactbits.dev/) integrados ao site com sua [licença](frontend/src/react-bits/LICENSE.md). Motion anima as transições entre cenas, GSAP coordena a caixa e Canvas Confetti marca a celebração. Os efeitos sonoros originais são sintetizados com Web Audio.
- O `StoryCard` usa o [Glass Surface](https://reactbits.dev/components/glass-surface) no convite e em cada etapa da experiência. Uma camada separada refrata somente a arte decorativa. O WebKit usa refração por espelhamento no convite e o vidro fosco oficial nas etapas interativas para reduzir o custo de renderização. O modo de movimento reduzido também usa vidro fosco.
- A API REST usa Express, Zod, Helmet, Multer, limite de tentativas e proteção de mutações por origem e cabeçalho. Os cookies são HttpOnly e usam Secure em HTTPS. A comunicação privada tem cache desabilitado.
- Better SQLite3 aplica migrations versionadas, chaves estrangeiras, transações `IMMEDIATE` e WAL. O sorteio usa embaralhamento criptográfico com rejeição de autoatribuições. O palco usa uma revisão persistida para impedir que requisições simultâneas avancem duas etapas.
- Sharp normaliza as fotos para WebP, corrige a orientação e remove metadados. FFprobe e FFmpeg verificam e convertem áudio para AAC em MP4. As mídias ficam no SQLite privado como BLOBs identificados por UUID. A revisão do pedido e suas mídias são trocadas na mesma transação, com remoção dos BLOBs excluídos. A API entrega mídias por sessão e inclui suporte a intervalos de bytes.
- Não há endpoint de pares completos. A cerimônia recebe somente o nome da pessoa sorteada na etapa de revelação. Os testes criam bancos temporários próprios e usam participantes fictícios.

## Produção em VPS Linux

1. Instale Node.js, Nginx, FFmpeg/FFprobe, PM2 e Certbot. Aponte o DNS de `natal.fuzzs.dev` para a VPS.
2. Faça o checkout em `/srv/amigo-secreto/app`. Crie `/srv/amigo-secreto/data` com permissão `0700` para o usuário de serviço. Copie `.env.example` para `.env` e use permissão `0600`.
3. Configure `NODE_ENV=production`, `DATA_DIR=/srv/amigo-secreto/data`, `PUBLIC_ORIGIN=https://natal.fuzzs.dev`, `PORT=3000`, `TRUST_PROXY=1` e `APP_SECRET`. Gere o segredo conforme o exemplo e guarde uma cópia privada. A API escuta somente no loopback.
4. Execute `npm ci`, `npm run build` e `npm run migrate`. Na primeira instalação, copie a lista privada para `$DATA_DIR/participants.json` e rode `npm run seed`. Inicie com `pm2 start deploy/ecosystem.config.cjs` e `pm2 save`.
5. Instale [deploy/nginx.conf](deploy/nginx.conf) em `sites-available` e habilite-o em `sites-enabled`. Valide com `sudo nginx -t` e recarregue. Emita HTTPS com `sudo certbot --nginx -d natal.fuzzs.dev`, habilite o redirecionamento para HTTPS e verifique a renovação com `sudo certbot renew --dry-run`.
6. Confira `GET /api/health` pelo domínio HTTPS. Aumente `client_max_body_size` no Nginx caso altere `MAX_UPLOAD_MB` e `MAX_IMAGES` de modo que os uploads excedam o limite de lote.

Para atualizar, salve um backup com `npm run admin -- backup:create`, atualize o checkout, rode `npm ci`, `npm run build` e `npm run migrate`, depois execute `pm2 restart amigo-secreto` e confira o health check. Preserve `.env`, o segredo e o diretório de dados em cada atualização. Para restaurar, pare o serviço via PM2, execute o comando de restauração e inicie o serviço novamente. Mantenha a cópia do segredo separada dos snapshots e use o segredo original ao restaurar em outro servidor.

## Testes e compatibilidade

```bash
npm test
npx playwright install chromium webkit
npm run build
npm run test:e2e
```

Os testes de API precisam de FFmpeg e FFprobe no PATH. A suíte de navegador usa Chromium em desktop 16:9 e com perfil Android e WebKit com perfil iPhone. Essas são emulações de viewport e navegador. A gravação com microfone, Safari e Chrome físicos, o navegador interno do WhatsApp e a apresentação em uma TV física requerem verificação nos aparelhos. HEIC depende dos decodificadores da instalação do Sharp. Quando o decodificador está indisponível, o site pede JPEG, PNG ou WebP. O áudio é normalizado no servidor antes de ficar disponível para reprodução.

Para a operação real ainda precisam ser definidos o horário da cerimônia, o domínio e o segredo de produção. A lista, os convites e as mídias devem permanecer no armazenamento privado. Um próximo refinamento possível é ensaiar a operação com os celulares e a TV que serão usados no Natal.
