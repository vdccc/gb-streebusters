/** The expanded street layout uses the existing fixed-grid simulation in its own page load. */
export const expandedDistrict =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('district') === 'expanded';
