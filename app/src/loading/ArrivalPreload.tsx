/**
 * Parses the downloaded arrival GLB into drei's useGLTF cache (the key the
 * scene's ArrivalSquare reads), outside the canvas, and reports when it is
 * ready. Loaded lazily, so three.js stays out of the shell bundle.
 */
import { Component, useEffect, type ReactNode } from "react";
import { usePrefetchedGLTF } from "./usePrefetchedGLTF";

function Probe({ url, onReady }: { url: string; onReady: () => void }) {
  usePrefetchedGLTF(url);
  useEffect(() => onReady(), [onReady]);
  return null;
}

class PreloadBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // The scene's ArrivalBoundary shows the message; here the overlay only steps aside.
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function ArrivalPreload({ url, onReady, onError }: { url: string; onReady: () => void; onError: () => void }) {
  return (
    <PreloadBoundary onError={onError}>
      <Probe url={url} onReady={onReady} />
    </PreloadBoundary>
  );
}
