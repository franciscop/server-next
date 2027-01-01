export type Time = {
  (name: string): void;
  times: [string, number][];
  headers: () => string;
};

export default function createTime(): Time {
  const times: [string, number][] = [["init", performance.now()]];
  const time = (name: string) => times.push([name, performance.now()]);
  time.times = times;
  time.headers = () => {
    const r = (t: number) => Math.round(t);
    const times = time.times;
    const timing = times
      .slice(1)
      .map(([name, time], i) => `${name};dur=${r(time - times[i][1])}`)
      .join(", ");
    return timing;
  };
  return time;
}
