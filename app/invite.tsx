import { router } from "expo-router";
import { FriendInviteModal } from "../src/friends/FriendInviteModal";
import { useAuth } from "../src/auth/AuthProvider";

export default function InviteScreen() {
  const { session } = useAuth();
  return (
    <FriendInviteModal
      key={session?.userId}
      onClose={() =>
        router.canGoBack() ? router.back() : router.replace("/home")
      }
    />
  );
}
