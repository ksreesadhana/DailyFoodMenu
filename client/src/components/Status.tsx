interface StatusProps {
  loading: boolean;
  error: string | null;
  hasData: boolean;
}

/** Loading / error line shared by all pages. Renders nothing once data is shown. */
export function Status({ loading, error, hasData }: StatusProps) {
  if (error) {
    return (
      <p className="status error" role="alert">
        {error}
      </p>
    );
  }
  if (loading && !hasData) return <p className="status">Loading…</p>;
  return null;
}
