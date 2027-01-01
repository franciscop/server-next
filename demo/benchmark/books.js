// The same data for every server
export default Array.from({ length: 20 }, (_, id) => ({
  id,
  title: `Book ${id}`,
  year: 1990 + id,
}));
