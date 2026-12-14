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
  const votes = voteForest(x)
  const plausible = b.tc >= 38 || slope > 0.05 || (b.tc - b.ta >= 4 && slope > 0.01)
  const risk =
    Math.max(b.tc, b.ta) >= 40 ? 3
    : votes > TREES.length / 2 && plausible ? 2
    : votes >= 30 || slope > 0.04 || b.tc - b.ta >= 5 ? 1
    : 0
  return { votes, trees: TREES.length, origin: REPORT.origin, slope: roundTo(slope, 3), risk }
}
