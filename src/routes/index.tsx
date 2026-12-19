import { createFileRoute } from "@tanstack/react-router";
import { HelioApp } from "@/components/helio-app";

export const Route = createFileRoute("/")({
  component: Home,
});

function Home() {
  return <HelioApp />;
}
