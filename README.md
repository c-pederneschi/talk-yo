# talkyo

Um chat em tempo real feito com Next.js, Socket.IO e Supabase. Cada conversa tem um link próprio, como `/nomedasala`; quem abre o link escolhe um apelido antes de entrar. Inclui emojis, envio de imagens, menções com `@apelido`, links para outras salas com `#sala`, lista de quem está online (com "visto por último"), respostas, confirmação de leitura, aviso de digitação, notificações com som opcional e cores personalizáveis.

## Requisitos

- Node.js 20 ou superior
- npm

## Banco de dados

Mensagens, participantes e imagens ficam em um projeto da [Supabase](https://supabase.com). Em um projeto novo, execute os arquivos de `supabase/migrations/` no SQL Editor; eles criam as tabelas, as funções e o bucket privado `chat-images`.

O servidor precisa de duas variáveis de ambiente. Localmente, coloque-as em um arquivo `.env.local`, que não vai para o Git:

```bash
SUPABASE_URL=https://seu-projeto.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
```

A chave secreta dá acesso total ao banco: use-a só no servidor e nunca em uma variável `NEXT_PUBLIC_`. Sem as variáveis, ou se o banco não responder, o servidor não inicia.

## Rodar localmente

```bash
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000) para criar ou abrir uma sala. Compartilhe o link gerado (por exemplo, `http://localhost:3000/nomedasala`) para convidar outras pessoas. Cada sala tem histórico independente.

Para compilar e iniciar em modo de produção:

```bash
npm run build
npm start
```

Fotos grandes são reduzidas no navegador antes do envio; o servidor aceita PNG, JPG, GIF e WebP de até 5 MB. Como o Socket.IO utiliza um servidor Node.js próprio, e a presença fica na memória dele, hospede a aplicação em uma única instância que fique ativa, não em uma plataforma exclusivamente serverless.
