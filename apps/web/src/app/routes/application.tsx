import { useParams } from "react-router";
import { ApplicationPage } from "@/features/applications/components/application-detail";

export default function ApplicationRoute() {
  const { id = "" } = useParams();
  return <ApplicationPage key={id} id={id} />;
}
