import { ErrorScreen } from "@/components/ErrorScreen";

export default function NotFound() {
  return (
    <ErrorScreen title="There is no page here">
      <p>The address may be misspelled, or the page may have moved.</p>
    </ErrorScreen>
  );
}
