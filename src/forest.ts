import forestData from './forestData.json'

type TreeNode = number | [number, number, TreeNode, TreeNode]
const TREES = forestData.trees as TreeNode[]
const REPORT = forestData.report

function roundTo(n: number, digits: number): number {
  const f = 10 ** digits
  return Math.round((n + Number.EPSILON) * f) / f
}

function voteForest(x: number[]): number {
  let votes = 0
  for (let node of TREES) {
    while (Array.isArray(node)) {
      node = x[node[0]] <= node[1] ? node[2] : node[3]
    }
    votes += node
  }
  return votes
}

export function adviseForest(a: any, b: any) {
  if (!a || !a.valid || !b || !b.valid || b.seq !== a.seq + 1) return null
  const dt = (b.ms - a.ms) / 1000
  if (dt < 0.5 || dt > 1.6) return null
  const slope = (b.tc - a.tc) / dt
  const x = [b.v, b.i, b.tc, b.ta, b.tc - b.ta, slope, b.w]
  return { votes: voteForest(x), trees: TREES.length, origin: REPORT.origin, slope: roundTo(slope, 3) }
}
