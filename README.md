# Sistema de Controle Financeiro

Sistema web para registro e acompanhamento de despesas por equipe e categoria, com dashboard, relatórios, controle de perfis de acesso e comprovantes anexados.

## Tecnologias

- React + TypeScript + Vite
- Tailwind CSS
- Supabase (banco de dados, autenticação e armazenamento)
- Recharts (gráficos)
- Lucide React (ícones)

## Estrutura do banco de dados

| Tabela | Finalidade |
| --- | --- |
| `profiles` | Usuários do sistema (perfil `admin`, `financeiro` ou `consulta`, status ativo/inativo) |
| `teams` | Equipes (desativação lógica — o histórico é preservado) |
| `categories` | Categorias de despesas (iniciais: Combustível, Refeição, Material de consumo, Outros) |
| `expenses` | Lançamentos financeiros — `NUMERIC(12,2)`, exclusão lógica via `deleted_at` |
| `expense_attachments` | Metadados dos comprovantes (armazenamento privado, bucket `receipts`) |
| `audit_logs` | Registro automático de criações, alterações e exclusões de despesas (trigger) |

Segurança aplicada no banco: RLS habilitado em todas as tabelas, políticas por perfil (leitura para todos os autenticados; escrita em despesas apenas para `financeiro`/`admin`; gestão de equipes, categorias e usuários apenas para `admin`), auditoria automática via trigger e bucket de comprovantes privado.

## Configuração do Supabase

1. Crie um projeto em [supabase.com](https://supabase.com) (plano gratuito funciona).
2. No SQL Editor do projeto, execute as migrações em `supabase/migrations` (ou aplique o schema inicial indicado neste repositório).
3. Copie a URL do projeto e a chave anônima (anon key) em Project Settings → API.

## Variáveis de ambiente

Crie um arquivo `.env` na raiz:

```
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=sua-chave-anonima
```

A chave secreta (service role) nunca deve ser colocada no frontend.

## Execução local

```
npm install
npm run dev
```

## Como criar o primeiro administrador

O cadastro público é desativado. O fluxo correto é:

1. Crie o primeiro usuário pelo painel do Supabase (Authentication → Users → Add user).
2. No SQL Editor, promova-o a administrador:

```sql
UPDATE public.profiles SET role = 'admin' WHERE id = (
  SELECT id FROM auth.users WHERE email = 'admin@empresa.com'
);
```

Alternativamente, o primeiro usuário que entrar no sistema pode se auto-promover usando a função `promote_first_admin()` enquanto nenhum administrador existir:

```sql
SELECT public.promote_first_admin(); -- executado como o usuário autenticado
```

Depois disso, apenas administradores criam usuários e definem permissões.

## Perfis de acesso

- **Administrador**: acesso total (usuários, equipes, categorias, despesas, relatórios).
- **Financeiro**: registrar, editar e consultar despesas, gerenciar comprovantes, consultar equipes e relatórios.
- **Consulta**: apenas visualização (dashboard, equipes, lançamentos, relatórios).

## Gerar versão de produção

```
npm run build
```

O resultado fica em `dist/` e pode ser hospedado em qualquer serviço de arquivos estáticos.

## Estrutura do projeto

```
src/
  components/       Componentes reutilizáveis (layout, proteção de rotas)
  context/          Contextos de autenticação e tema
  lib/              Cliente Supabase e utilitários de formatação
  pages/            Páginas (Dashboard, Lançamentos, Equipes, Categorias, Relatórios, Usuários, Login)
  types/            Tipos TypeScript compartilhados
supabase/
  migrations/       Migrações SQL aplicadas ao banco
```

## Modo temporário sem autenticação

Enquanto o login estiver com problemas, `AUTH_DISABLED` está como `true` em `src/context/AuthContext.tsx`: a rota `/` abre o Dashboard diretamente, `/login` não faz parte do fluxo e `ProtectedRoute` apenas renderiza as rotas. Os arquivos de autenticação foram preservados.

Para que o banco funcione sem sessão, aplique no Supabase a migration `supabase/migrations/20261201150000_temporary_no_auth_access.sql`. Sem ela, as políticas e os `GRANT`s originais (`TO authenticated`) bloqueiam: leitura/escrita de `profiles`, `teams`, `categories`, `expenses`, `expense_attachments`, upload/leitura/exclusão de comprovantes em `storage.objects` e as RPCs `admin_create_user`, `admin_set_user_role` e `admin_set_user_active`. Nenhuma chave `service_role` é utilizada.

A migration mantém o RLS ativo e não altera as políticas originais: adiciona políticas/grants apenas para `anon` nas operações usadas pela interface. Como não há `auth.uid()`, `created_by` e `uploaded_by` passam a aceitar nulo temporariamente.

Para reativar o login: execute `supabase/revert_temporary_no_auth_access.sql`, reexecute `supabase/migrations/20261201141931_add_user_management.sql`, defina `AUTH_DISABLED = false` e restaure a rota `/login` em `src/App.tsx`.

## Roadmap de desenvolvimento

- Etapa 1 — Estrutura inicial, identidade visual, layout, navegação e autenticação (concluída)
- Etapa 2 — Banco de dados, permissões e gerenciamento de usuários (concluída)
- Etapa 3 — Equipes e categorias (concluída)
- Etapa 4 — Lançamentos financeiros e comprovantes (concluída)
- Etapa 5 — Dashboard e indicadores financeiros (concluída)
- Etapa 6 — Relatórios, gráficos e exportação PDF/Excel (concluída)
- Etapa 7 — Responsividade, testes e ajustes finais (concluída)
