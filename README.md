# talkyo

Um chat em tempo real feito com Next.js, Socket.IO e SQLite. Cada conversa tem um link próprio, como `/nomedasala`; quem abre o link escolhe um apelido antes de entrar. Inclui emojis, envio de imagens menções com `@apelido`, links para outras salas com `#sala`, lista de quem está online (com "visto por último"), respostas, confirmação de leitura, aviso de digitação, notificações com som opcional e cores personalizáveis.

## Requisitos

- Node.js 20 ou superior
- npm

## Rodar localmente

```bash
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000) para criar ou abrir uma sala. Compartilhe o link gerado (por exemplo, `http://localhost:3000/nomedasala`) para convidar outras pessoas. Cada sala tem histórico independente, salvo em `data/chat.sqlite`.

Para compilar e iniciar em modo de produção:

```bash
npm run build
npm start
```

Imagens PNG, JPG, GIF e WebP de até 5 MB são salvas em `public/uploads/`. Tanto o banco de dados quanto os arquivos enviados ficam no disco local, portanto o servidor precisa de armazenamento persistente. Como o Socket.IO utiliza um servidor Node.js próprio, esta aplicação deve ser hospedada em um ambiente que mantenha esse servidor ativo, não em uma plataforma exclusivamente serverless.
