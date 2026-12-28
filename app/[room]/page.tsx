import { notFound } from "next/navigation";
import RoomExperience from "@/components/room-experience";
import { isValidRoomSlug } from "@/lib/rooms";

export default async function RoomPage({
  params,
}: {
  params: Promise<{ room: string }>;
}) {
  const { room } = await params;
  if (!isValidRoomSlug(room)) notFound();

  return <RoomExperience room={room} />;
}
