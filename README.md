# Faro — Controle Financeiro Pessoal (Offline-First)

PWA mobile-first leve, **100% gratuita** (roda direto no **GitHub Pages**, sem servidor pago), feita para controlar os gastos soltos do dia a dia em **3 segundos**.

## O que o Faro faz

- **Offline-first no celular**: salva tudo direto na memória do aparelho (`localStorage`), abre instantâneo mesmo sem sinal de internet, e funciona sem precisar pagar Railway/servidor.
- **Lançamento em 3 segundos**: botão `+ Gasto` sempre no dedão, atalhos `+10 / +15 / +20 / +50`, chips grandes e continhas diretas (`+ − × ÷ =`).
- **Calculadora embutida**: ícone no topo com teclado para o dedão, impacto ao vivo na semana (*"se gastar isso, ficam R$ X livres"*) e botão **Lançar como gasto**.
- **Tema automático dia/noite**: claro de dia (6h–19h) com o cachorrinho pretinho, escuro de noite (19h–6h) com o cachorrinho branquinho.
- **Radar "No faro"**: acompanha semanalmente os seus gastos soltos com barra de limite semanal e **contador de vezes na semana**.
- **Importação de extrato CSV / OFX**: Nubank (conta e fatura) e Itaú, ignorando pagamentos de fatura/Caixinhas e evitando duplicar lançamentos manuais.
- **Backup em JSON**: baixe e restaure seus dados em 1 toque (inclusive para trazer o que você já lançou no PC).

## Como publicar grátis no GitHub Pages

1. Crie um repositório no GitHub chamado `faro` (pode ser **público** — como seus dados ficam só no seu celular, **nenhum dado financeiro seu vai para o GitHub**! No plano grátis do GitHub, Pages funciona em repositório público).
2. Suba os arquivos desta pasta para o branch `main` do repositório.
3. No GitHub, vá em **Settings → Pages → Build and deployment → Source** e escolha **GitHub Actions**.
4. O workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) publica a pasta `public/` automaticamente em `https://SEU-USUARIO.github.io/faro/`.
5. Abra essa URL no celular e toque em **"Adicionar à tela inicial"**.

## Como passar o que você já preencheu no PC para o celular

1. No PC, rode `node src/server.mjs` e abra `http://localhost:3000`.
2. Vá em **Plano → Baixar backup** (salva `faro-backup-YYYY-MM-DD.json`).
3. Mande esse arquivo para você mesmo no celular (ex.: WhatsApp "Mensagens salvas" ou Google Drive).
4. Abra o Faro no celular e toque em **Já tenho um backup (.json)** (ou em **Plano → Restaurar backup**).

## Rodar testes localmente

```bash
npm run check
npm test
```
