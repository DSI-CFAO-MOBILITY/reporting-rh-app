declare module '*.md' {
  const blocs: import('./compiler').BlocGuide[]
  export default blocs
}
