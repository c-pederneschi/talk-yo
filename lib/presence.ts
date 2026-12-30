import type { OnlineUser } from "./chat-types";

export interface PresenceMember {
  socketId: string;
  clientId: string;
  name: string;
}

/**
 * Lista de pessoas online do ponto de vista de um cliente. Conexões do mesmo
 * navegador com o mesmo apelido (várias abas, ou uma reconexão enquanto a
 * conexão antiga ainda não expirou) contam como uma só pessoa.
 */
export function listOnlineUsers(
  members: PresenceMember[],
  viewer: PresenceMember,
): OnlineUser[] {
  const keyOf = (member: PresenceMember) =>
    JSON.stringify([member.clientId, member.name]);
  const unique = new Map<string, PresenceMember>();
  for (const member of members) {
    if (!unique.has(keyOf(member))) unique.set(keyOf(member), member);
  }

  return [...unique]
    .map(([key, member]) => ({
      id: member.socketId,
      name: member.name,
      isYou: key === keyOf(viewer),
    }))
    .sort(
      (a, b) =>
        Number(b.isYou) - Number(a.isYou) || a.name.localeCompare(b.name, "pt-BR"),
    );
}
