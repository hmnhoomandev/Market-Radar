/** The turning radar shown while something takes a while: large where content will appear, small beside a line of text. */
export function RadarSpinner({ size = 'md', still }: { size?: 'sm' | 'md' | 'lg'; still?: boolean }) {
  return <span className="radar-spin" data-size={size} data-still={still || undefined} aria-hidden="true"><i /><i /><i /><b /></span>;
}
