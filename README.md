# Leandro Queiroz — Advocacia Previdenciária (PWA)

Site instalável (celular/PC) para prazos, audiências, petições e processos, com alertas.
Sem backend: os dados ficam no aparelho (IndexedDB). Faça backup (Config → Baixar backup).

## Publicar (HTTPS é obrigatório para PWA, alertas e login Microsoft)
Hospede esta pasta como site estático: GitHub Pages, Netlify, Cloudflare Pages ou Azure Static Web Apps.
Teste local: `python3 -m http.server 8765` e abra http://127.0.0.1:8765 (localhost vale como seguro).
Instalar: Chrome/Edge → "Instalar app"; iPhone (Safari) → Compartilhar → "Adicionar à Tela de Início" (alertas no iOS exigem iOS 16.4+ e app instalado).

## Microsoft 365 (Outlook)
1. entra.microsoft.com → Identidades → Aplicativos → Registros de aplicativo → Novo registro.
2. Tipos de conta: conforme o seu caso (pessoal + trabalho = "common").
3. URI de redirecionamento: plataforma **Aplicativo de página única (SPA)**, com a URL exata do site publicado (ex.: https://seu-site/index.html).
4. Permissões da API (Microsoft Graph, delegadas): `User.Read`, `Calendars.ReadWrite`, `offline_access`.
5. Copie o "ID do aplicativo (cliente)" para Config → Microsoft 365 → Conectar.
Fluxo: OAuth 2.0 código + PKCE direto do navegador; o token fica no aparelho.

## Tramitação Inteligente (API oficial, via proxy)
Documentação: https://planilha.tramitacaointeligente.com.br/api/docs.json (API REST, Bearer token; exige plano Ouro ou superior).
A API **não responde a preflight CORS**, então o navegador não pode chamá-la direto. Solução: `worker/` (Cloudflare Worker, plano gratuito basta):
1. Gere a chave em https://planilha.tramitacaointeligente.com.br/api/chaves (vale enquanto quem a criou for administrador).
2. Edite `worker/wrangler.toml` → `ALLOWED_ORIGIN` = URL exata do seu app (ex.: https://usuario.github.io).
3. `cd worker && npx wrangler deploy`, depois `npx wrangler secret put TRAMITA_TOKEN` (cole a chave da API) e `npx wrangler secret put APP_KEY` (invente uma senha longa).
4. No app: Config → Tramitação → URL do Worker + APP_KEY → Sincronizar.
Segurança: o token da API fica só no Worker. O Worker libera apenas GET em atividades/processos/publicações/clientes e PATCH que só conclua/reabra atividade; recusa outras origens e chave errada.
Sincroniza: atividades (prazo, audiência, perícia, tarefas), processos ativos e publicações não lidas (com `inicio_do_prazo_date` calculado pelo Tramitação). Honorários (Income) e despesas (Expense) são ignorados. Ao concluir no app, reflete no Tramitação.
Alternativa sem proxy: importar JSON (formato de `seed.json`, mantido FORA do repositório).

## Alertas
- App aberto: verificação a cada minuto.
- App instalado (Chrome/Edge/Android): verificação periódica do sistema (horário não garantido).
- Alarme garantido: sincronize com o Outlook (lembretes nativos). Push com app fechado e horário exato exige servidor (Web Push/VAPID).

## Contagem de prazos (core.js)
CPC art. 219 (dias úteis), 220 (recesso 20/12–20/01), 224 (§1º prorrogação, §2º publicação = 1º dia útil seguinte ao DJe, §3º início no 1º dia útil seguinte),
180/183/186 (dobro), Lei 9.099 art. 12-A, CLT art. 775. Só feriados NACIONAIS + Sexta-feira da Paixão; inclua os locais em Config.
Não contempla: suspensões por portaria/indisponibilidade do sistema, feriados forenses locais não cadastrados, prazos de tribunais com calendário próprio.
**A data calculada é auxiliar; confira antes de depender dela.**

## Publicar no GitHub Pages
1. github.com → New repository (público é exigido no plano gratuito; **não suba dados de clientes**). 
2. "uploading an existing file" → arraste o conteúdo desta pasta (não o zip) → Commit.
3. Settings → Pages → Source: Deploy from a branch → `main` / `(root)` → Save. O site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.
4. Worker: `ALLOWED_ORIGIN` = `https://SEU-USUARIO.github.io` (só a origem, sem o caminho do repositório).
5. Entra ID: redirect URI SPA = `https://SEU-USUARIO.github.io/NOME-DO-REPO/index.html`.
6. Primeiro uso: Config → Tramitação → Sincronizar (os dados vêm da API; nada fica no repositório).
