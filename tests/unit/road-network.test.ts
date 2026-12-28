import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { haversineKm } from '@/domain/geo'
import { along, createNetwork, type NetworkFile, type Position } from '@/lib/road-network'
import { outlets, warehouses } from '@/services/mock/masters'

const length = (p: Position[]) => p.slice(1).reduce((n, [lng, lat], i) => n + haversineKm({ lng: p[i]![0], lat: p[i]![1] }, { lng, lat }), 0)

describe('road network', () => {
  const oman = createNetwork(JSON.parse(readFileSync('src/components/map/data/network.json', 'utf8')) as NetworkFile)
  const depot = { lat: warehouses[0]!.latitude, lng: warehouses[0]!.longitude }

  test('every mapped outlet is reached by road, there and back', () => {
    for (const o of outlets.filter((x) => x.latitude != null)) {
      const place = { lat: o.latitude!, lng: o.longitude! }
      const straight = haversineKm(depot, place)
      for (const path of [oman.path(depot, place), oman.path(place, depot)]) {
        expect(path.length, o.name).toBeGreaterThan(3)
        expect(length(path), o.name).toBeLessThan(straight * 2.2 + 12)
        // No jumps between pieces of road.
        const gaps = path.slice(2, -1).map(([lng, lat], i) => haversineKm({ lng: path[i + 1]![0], lat: path[i + 1]![1] }, { lng, lat }))
        expect(Math.max(...gaps), o.name).toBeLessThan(12)
      }
    }
  })
  test('one-way roads are not used against their direction', () => {
    const net = createNetwork({ nodes: [5800000, 2300000, 5801000, 2300000, 5800500, 2301000], roads: [[0, 1, 0, 60, [5800000, 2300000, 1000, 0]], [1, 2, 1, 60, [5801000, 2300000, -500, 1000]], [2, 0, 1, 60, [5800500, 2301000, -500, -1000]]] })
    const [a, b] = [{ lng: 58, lat: 23 }, { lng: 58.01, lat: 23 }]
    expect(net.path(a, b)).not.toContainEqual([58.005, 23.01])
    expect(net.path(b, a)).toContainEqual([58.005, 23.01])
  })
  test('a place far from known roads gets a straight line', () => {
    expect(oman.path(depot, { lat: 17, lng: 54 })).toEqual([[depot.lng, depot.lat], [54, 17]])
  })
  test('position and heading along the way', () => {
    const way: Position[] = [[58, 23], [58.1, 23], [58.1, 23.1]]
    expect(along(way, 0.1).heading).toBeCloseTo(90)
    expect(along(way, 0.9).heading).toBeCloseTo(0)
    expect(along(way, 5)).toMatchObject({ lng: 58.1, lat: 23.1 })
    expect(along(way, -1)).toMatchObject({ lng: 58, lat: 23 })
  })
})
