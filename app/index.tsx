import { Redirect } from "expo-router";
import { useAuth } from "../src/auth/AuthProvider";
import { entryDestination } from "../src/auth/entry";
export default function Entry() {
  const { completed, session } = useAuth();
  return <Redirect href={entryDestination(completed, session)} />;
}
