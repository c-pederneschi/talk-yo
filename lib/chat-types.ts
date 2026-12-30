export interface ChatMessage {
  id: number;
  name: string;
  text: string;
  imageUrl: string | null;
  createdAt: string;
}

export interface NewMessage {
  text: string;
  imageUrl?: string | null;
}

export interface OnlineUser {
  id: string;
  name: string;
  isYou: boolean;
}

export interface JoinIdentity {
  name: string;
  clientId: string;
}

export interface JoinAcknowledgement {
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
  "presence:update": (users: OnlineUser[]) => void;
}

export interface ClientToServerEvents {
  "chat:join": (
    room: string,
    identity: JoinIdentity,
    acknowledge?: (result: JoinAcknowledgement) => void,
  ) => void;
  "chat:rename": (name: string) => void;
  "chat:send": (
    message: NewMessage,
    acknowledge: (result: SendAcknowledgement) => void,
  ) => void;
}

export interface ChatSocketData {
  room?: string;
  name?: string;
  clientId?: string;
}
