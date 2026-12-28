export interface ChatMessage {
  id: number;
  name: string;
  text: string;
  imageUrl: string | null;
  createdAt: string;
}

export interface NewMessage {
  name: string;
  text: string;
  imageUrl?: string | null;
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
}

export interface ClientToServerEvents {
  "chat:join": (
    room: string,
    acknowledge?: (result: JoinAcknowledgement) => void,
  ) => void;
  "chat:send": (
    message: NewMessage,
    acknowledge?: (result: SendAcknowledgement) => void,
  ) => void;
}

export interface ChatSocketData {
  room?: string;
}
