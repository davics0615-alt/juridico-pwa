# Worker Tramitação + push periódico

O Worker faz duas funções: continua como proxy da API oficial do Tramitação (usado pelo app) e consulta publicações não lidas a cada 15 minutos. Uma publicação nova gera Web Push mesmo com o app fechado. O agendamento é do Cloudflare; não depende de execução em segundo plano no celular.

## Instalação

1. No Cloudflare, crie um namespace KV: `npx wrangler kv namespace create PUSH_STORE`. Copie o `id` retornado para `worker/wrangler.toml`, substituindo `SUBSTITUA_PELO_ID_DO_KV`.
2. Gere um par VAPID na pasta `worker`: `node scripts/generate-vapid.mjs`. Configure os valores retornados como secrets do Worker:
   - `VAPID_PUBLIC_KEY`
   - `VAPID_PRIVATE_KEY`
   - `VAPID_SUBJECT` já está em `wrangler.toml` como contato; altere para um e-mail válido.
3. Ajuste `ALLOWED_ORIGIN` para a origem do site, sem caminho (por exemplo, `https://davics0615-alt.github.io`). Configure os secrets já usados pelo proxy:
   - `TRAMITA_TOKEN`: token da API do Tramitação.
   - `APP_KEY`: senha longa compartilhada com o app.
4. Publique: `cd worker && npx wrangler deploy`.
5. No app, abra Config → Tramitação, informe a URL do Worker e `APP_KEY`, salve e use o novo cartão **Avisos push** para ativar notificações. Autorize o navegador quando solicitado.

Exemplo de comandos para cadastrar segredos (execute em `worker/`):

```sh
npx wrangler secret put TRAMITA_TOKEN
npx wrangler secret put APP_KEY
npx wrangler secret put VAPID_PUBLIC_KEY
npx wrangler secret put VAPID_PRIVATE_KEY
```

O cron está em `worker/wrangler.toml` como `*/15 * * * *`; para executar a cada 30 minutos, troque para `*/30 * * * *` e publique novamente. O primeiro ciclo apenas registra as publicações atuais como referência, evitando uma enxurrada inicial de notificações. O KV mantém identificadores por 60 dias e inscrições push. A API é consultada para publicações não lidas disponibilizadas nos últimos 30 dias.

## Observações importantes

- O plano gratuito do Workers/KV é suficiente para uso pessoal leve, sujeito aos limites atuais da Cloudflare e do plano do Tramitação.
- iPhone: iOS 16.4 ou superior, Safari, app adicionado à Tela de Início e permissão de notificações concedida pelo app instalado. A instalação precisa ocorrer antes de ativar o push.
- O cron roda dentro da janela de agendamento do Cloudflare, não é um relógio de precisão ao segundo. A entrega também depende do serviço push do navegador e da rede/dispositivo. É confiável para avisar sobre novidades, mas não substitui alertas legais de prazo nem garante horário exato de entrega.
- Web Push é criptografado entre Worker e navegador. Não armazene dados de clientes no repositório. As notificações incluem número do processo/tribunal quando fornecidos pelo Tramitação; avalie a exposição em telas bloqueadas.
- Se o Worker já estiver publicado com outra configuração, preserve os seus IDs e variáveis ao mesclar este `wrangler.toml`.
