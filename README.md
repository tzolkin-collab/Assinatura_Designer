# Designer Assinatura

O **Designer Assinatura** é uma ferramenta interna do contrato **Assinatura** para produzir criativos visuais (apresentações, propostas e posts) com IA. Não é um SaaS: não há planos, cobrança nem self-service.

O sistema orquestra modelos Google Gemini para gerar decks no formato `html-design`, oferece um editor visual com histórico de versões, uma Biblioteca de Mídia por marca, um servidor MCP para agentes externos e entrega a arte pronta para o Canva via fila assíncrona.

---

## 🧱 Stack

| Camada | Tecnologias |
|---|---|
| **Backend** (`backend/`) | Node.js, Express, TypeScript (ESM), Prisma + PostgreSQL, Redis, BullMQ, Puppeteer Cluster, servidor MCP (OAuth 2.1) |
| **Frontend** (`frontend/`) | Next.js 16 (App Router), React 19, TypeScript, CSS Modules |
| **IA** | Google Gemini (planner, artista, revisor, Cérebro do Designer) |
| **Armazenamento** | Cloudflare R2 |

### Organização do código

- `backend/src/` em pastas de domínio: `infra/`, `ai/`, `auth/`, `brand/`, `designerBrain/`, `design/`, `media/`, `export/`, `studio/`, `integrations/`, `agents/`, `mcp/`, `routes/`, `middleware/` — testes espelhados em `backend/src/__tests__/<domínio>/`.
- `frontend/src/` com `types/`, `hooks/`, `lib/{api,brand,design,format,navigation,studio}/`, `components/<área>/` (kebab-case) e `styles/`.

---

## 🚀 Comandos

```bash
# Backend
cd backend
pnpm install
pnpm run lint && pnpm run build && pnpm test

# Frontend
cd frontend
pnpm install
pnpm exec tsc --noEmit && pnpm run build && pnpm test
```

---

## 📚 Documentação

- **[Checklist de Finalização](docs/CHECKLIST-FINALIZACAO.md)** — passo a passo simples (Blocos 0 → 7) do que falta para fechar o sistema.
- **[Auditoria técnica e consultoria (2026-12-01)](docs/audits/2026-12-01-auditoria-e-consultoria.md)** — riscos priorizados e roadmap técnico.
- **[Índice da documentação](docs/README.md)** — catálogo completo de docs.
- **[Plano de consolidação](docs/architecture/PLANO-CONSOLIDACAO.md)** — plano canônico de arquitetura.
- **[Designer como servidor MCP](docs/architecture/MCP-DESIGNER.md)** — OAuth, ferramentas e segurança.
- **[Diretrizes do projeto (GEMINI.md)](GEMINI.md)** — regras técnicas e de produto obrigatórias.
- **[Migrações do banco](backend/prisma/MIGRATIONS.md)** — procedimento seguro de schema.
