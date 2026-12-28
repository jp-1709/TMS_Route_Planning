/** Route colors in fixed order. Cards, lists and the map name the trip as well, so color is never the only sign. */
const COLORS = ['#4cc3ff', '#ff9f43', '#b78bff', '#3ddc97', '#ff7b98', '#ffd93d', '#5eead4', '#f28fd8', '#a9cc4b', '#9fb4ff']
export const routeColor = (index: number) => COLORS[Math.max(0, index) % COLORS.length]!
