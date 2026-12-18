/** Charts draw on a canvas, which jsdom has not: their data as text instead. */
type Props = Readonly<{ data: { labels: string[]; datasets: Array<{ data: number[] }> } }>;
const Plain = ({ data }: Props) => <pre>{JSON.stringify([data.labels, ...data.datasets.map((d) => d.data)])}</pre>;
export const Doughnut = Plain;
export const PolarArea = Plain;
export const Line = Plain;
export const Bar = Plain;
