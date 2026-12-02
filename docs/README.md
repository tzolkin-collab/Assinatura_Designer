# Documentação do Designer Assinatura

Índice central da documentação. Toda pasta abaixo tem um papel: se um documento novo não couber em nenhuma, ele provavelmente é histórico e vai para `_archive/`.

> **Início aqui:**
> - **[Checklist de Finalização (guia passo a passo direto)](CHECKLIST-FINALIZACAO.md)** — lista prática na ordem certa (**Bloco 0 → Bloco 7**) até o sistema ficar 100% pronto.
> - **[Auditoria Técnica e Consultoria (2026-12-01)](audits/2026-12-01-auditoria-e-consultoria.md)** — achados detalhados dos 4 pilares (`P0`/`P1`/`P2`) com linhas exatas e roadmap.

---

## 🏛️ Arquitetura e planos ativos — `architecture/`

Documentos canônicos. Atualize aqui antes de mudar o comportamento correspondente no código.

| Documento | Conteúdo |
|---|---|
| [PLANO-CONSOLIDACAO.md](architecture/PLANO-CONSOLIDACAO.md) | Plano de consolidação: motores legados, conectores unificados, Brand Kit, exportação para o Canva. |
| [MCP-DESIGNER.md](architecture/MCP-DESIGNER.md) | Designer como servidor MCP (OAuth 2.1 + Streamable HTTP): agentes suportados, variáveis, segurança, ferramentas, testes. |
| [MCP-DESIGNER-PLANO-FERRAMENTAS.md](architecture/MCP-DESIGNER-PLANO-FERRAMENTAS.md) | Plano completo das ferramentas MCP, escopos e ordem de entrega. |
| [CHECKLIST-CEREBRO-DESIGNER.md](architecture/CHECKLIST-CEREBRO-DESIGNER.md) | Checklist do Cérebro do Designer (camadas, regras e guardrails). |

## 🔍 Auditorias e revisões técnicas — `audits/`

Nome no formato `AAAA-MM-DD-assunto.md`. São fotografias datadas: a mais recente prevalece.

| Data | Documento |
|---|---|
| 2026-12-01 | [Auditoria técnica e consultoria (4 pilares)](audits/2026-12-01-auditoria-e-consultoria.md) |
| 2026-10-15 | [Revisão do que está obsoleto](audits/2026-10-15-revisao-obsoletos.md) |
| 2026-10-15 | [Revisão de design da interface](audits/2026-10-15-revisao-design-interface.md) |
| 2026-10-15 | [Achados do exemplo Amanda](audits/2026-10-15-achados-exemplo-amanda.md) |
| 2026-07-31 | [Code review arquitetural](audits/2026-07-31-code-review.md) |

## 🤝 Handoffs entre sessões — `handoffs/`

| Data | Documento |
|---|---|
| 2026-10-23 | [Handoff do Cérebro da IA](handoffs/2026-10-23-handoff-cerebro-da-ia.md) |
| 2026-10-19 | [Estado consolidado](handoffs/2026-10-19-estado-consolidado.md) |
| 2026-10-17 | [Handoff do Designer](handoffs/2026-10-17-handoff-designer.md) |
| 2026-10-06 | [Handoff inicial](handoffs/2026-10-06-handoff-inicial.md) |

## 🧩 Especificações de features — `features/`

- [01 · Biblioteca de mídia](features/01_biblioteca_midia.md)
- [02 · Gestão de equipe](features/02_gestao_equipe.md)
- [05 · Histórico de versões](features/05_historico_versao.md)

## 📋 Produto / PO — `po/`

Briefs, checklists de sessão e propostas de produto (ex.: limites do agente designer, sessão de navegador MCP).

## ✅ Aceite e testes reais — `aceite/`

[README](aceite/README.md) · [CHECKLIST-ACEITE](aceite/CHECKLIST-ACEITE.md) · [TESTE-MCP-REAL](aceite/TESTE-MCP-REAL.md) · prompts `P01`–`P16` em `aceite/prompts/`.

## 📊 Benchmarks — `benchmark/`

[README](benchmark/README.md) · [BASELINE-DESIGNER](benchmark/BASELINE-DESIGNER.md) (gerado por `backend/scripts/baselineGenerationRuns.ts` — não mover).

## ⚙️ Infraestrutura e regras do projeto

- [GEMINI.md](../GEMINI.md) — diretrizes técnicas e premissas de produto (fonte obrigatória).
- [backend/prisma/MIGRATIONS.md](../backend/prisma/MIGRATIONS.md) — procedimento de migrações do banco.

## 📦 Histórico — `_archive/`

Relatórios de sessão, auditorias antigas, roadmap antigo, planos já executados (`_archive/plans/`) e exportações `.docx` (`_archive/exports/`). Consultáveis como histórico, **não** são fonte de verdade.

---

**Última reorganização:** 2026-12-01
