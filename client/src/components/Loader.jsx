import { loadedPart, loadPart, partLabel } from '../parts.js';
import { useLoad } from '../state.jsx';
import { LoadError } from './ui.jsx';

// The one way waiting is shown: what is being loaded, how far it is, and a bar.
export function Loader({ percent, label }) {
  return (
    <div className="loader" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label}>
      <span>{label}</span><b>{percent}%</b><i className="track"><i style={{ width: `${percent}%` }} /></i>
    </div>
  );
}

const SKELETONS = {
  page: (
    <>
      <div className="stats">{Array.from({ length: 6 }, (_, index) => <div className="card stat" key={index}><span className="tile" /><b /><small /></div>)}</div>
      <div className="card tall" />
    </>
  ),
  rows: <div className="ghost-rows">{Array.from({ length: 6 }, (_, index) => <div key={index}><span className="tile" /><b /><small /></div>)}</div>,
};

// Combines everything a view still waits for into one percentage. `of` takes results of useLoad.
export function Loading({ of, skeleton }) {
  const waiting = of.filter((item) => !item.data);
  if (!waiting.length) return null;
  const percent = Math.floor(of.reduce((sum, item) => sum + (item.data ? 100 : item.progress.percent), 0) / of.length);
  return (
    <div className={`loading ${skeleton || ''}`} aria-busy="true">
      <Loader percent={percent} label={waiting[0].progress.label} />
      {skeleton && <div className="ghost" aria-hidden="true">{SKELETONS[skeleton]}</div>}
    </div>
  );
}

export const usePart = (name) => useLoad(partLabel(name), (report) => loadPart(name, report), [name], loadedPart(name));

export function Part({ part, name, ...props }) {
  const module = usePart(part);
  if (module.data) {
    const Component = module.data[name];
    return <Component {...props} />;
  }
  if (module.error) return <LoadError error={module.error} retry={() => location.reload()} />;
  return <Loading of={[module]} skeleton="page" />;
}