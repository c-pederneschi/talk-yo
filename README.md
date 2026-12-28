# talk-yo

Chat simples em Next.js com sincronização em tempo real via Socket.IO. As mensagens e imagens ficam em um banco SQLite em memória e são apagadas quando o servidor reinicia.

## Executar

```bash
npm install
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000) em uma ou mais abas para conversar. Para produção, rode `npm run build` e depois `npm start`.

As mensagens aceitam texto, emojis e imagens PNG, JPEG, GIF ou WebP de até 2 MB. Não há necessidade de configurar um serviço externo ou um arquivo de banco de dados.