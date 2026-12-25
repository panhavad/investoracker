// Turns several named pieces of work into one percentage plus the name of the piece being worked on.
// Pieces report how much of them is finished (0 to 1), so the figure follows real work and never a timer.
export function createProgress(pieces, onChange) {
  const state = pieces.map(({ label, weight = 1 }) => ({ label, weight, done: 0 }));
  const total = state.reduce((sum, piece) => sum + piece.weight, 0);
  let last = '';
  const emit = () => {
    const current = state.find((piece) => piece.done < 1) || state[state.length - 1];
    const percent = Math.floor((state.reduce((sum, piece) => sum + piece.weight * piece.done, 0) / total) * 100 + 1e-9);
    const key = `${percent}|${current.label}`;
    if (key !== last) onChange({ percent, label: current.label });
    last = key;
  };
  emit();
  return state.map((piece) => (fraction, label) => {
    piece.done = Math.max(piece.done, Math.min(1, fraction));
    if (label) piece.label = label;
    emit();
  });
}

// Runs pieces side by side: [{ label, weight, run(report) }]. Resolves with their results in order.
export function track(pieces, onChange) {
  const reports = createProgress(pieces, onChange);
  return Promise.all(
    pieces.map(async (piece, index) => {
      const result = await piece.run(reports[index]);
      reports[index](1);
      return result;
    }),
  );
}

// Lets a whole progress count as one piece of a larger one.
export const nested = (report) => ({ percent, label }) => report(percent / 100, label);