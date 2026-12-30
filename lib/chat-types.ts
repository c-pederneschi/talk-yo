export interface QuotedMessage {
  id: number;
  name: string;
  text: string;
  imageUrl: string | null;
}

export interface Mention {
  memberId: number;
  /** Apelido como estava quando a mensagem foi enviada. */
  name: string;
}

export interface ChatMessage {
  id: number;
  /** Autor; nulo em mensagens anteriores à existência de participantes. */
  memberId: number | null;
  name: string;
  text: string;
  imageUrl: string | null;
  createdAt: string;
  replyTo: QuotedMessage | null;
  mentions: Mention[];
}

export interface NewMessage {
  text: string;
  imageUrl?: string | null;
  replyToId?: number | null;
}

export interface RoomMember {
  id: number;
  name: string;
  online: boolean;
  lastSeen: string;
  /** Última mensagem vista. */
  lastReadId: number;
  /** Última mensagem que já existia quando a pessoa entrou pela primeira vez. */
  joinedAfterId: number;
}

export interface JoinIdentity {
  name: string;
  clientId: string;
}

export interface JoinAcknowledgement {
  ok: boolean;
  memberId?: number;
  messages?: ChatMessage[];
  /** Mensagens que mencionam quem entrou, da mais antiga para a mais nova. */
  mentions?: ChatMessage[];
  error?: string;
}

export interface HistoryAcknowledgement {
  ok: boolean;
  messages?: ChatMessage[];
  error?: string;
}

export interface SendAcknowledgement {
  ok: boolean;
  error?: string;
}

export interface ServerToClientEvents {
  "chat:new": (message: ChatMessage) => void;
  "chat:read": (memberId: number, messageId: number) => void;
  "chat:typing": (memberId: number, typing: boolean) => void;
  "members:update": (members: RoomMember[]) => void;
}

export interface ClientToServerEvents {
  "chat:join": (
    room: string,
    identity: JoinIdentity,
    acknowledge?: (result: JoinAcknowledgement) => void,
  ) => void;
  "chat:history": (
    messageId: number,
    acknowledge: (result: HistoryAcknowledgement) => void,
  ) => void;
  "chat:rename": (name: string) => void;
  "chat:read": (messageId: number) => void;
  "chat:typing": (typing: boolean) => void;
  "chat:send": (
    message: NewMessage,
    acknowledge: (result: SendAcknowledgement) => void,
  ) => void;
}

export interface ChatSocketData {
  room?: string;
  name?: string;
  memberId?: number;
}
