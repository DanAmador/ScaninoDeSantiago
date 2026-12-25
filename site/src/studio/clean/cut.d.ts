import type { Shape } from '../../world/setup'
import type { Place } from '../../journey'
type T = Place['transform']
export interface Points { n: number; pos: Float32Array; size: Float32Array; solid: Uint8Array }
export interface Sifted { gone: Uint8Array; all: number; each: number[]; loose: number }
export interface Judged { score: Uint8Array; why: Uint8Array; group: (p: number[]) => { points: number[][]; cell: number } | undefined; backdrop: boolean; cell: number; R: number; mid: number[] }
export const KINDS: Shape['kind'][]
export const REASONS: string[]
export const EDGE: number
export const MOST: number
export function axes(turn?: number[]): [number, number, number][]
export function table(shapes: Shape[], transform: T): Float32Array
export function inside(t: Float32Array, b: number, x: number, y: number, z: number): boolean
export function limit(loose: number): number
export function sift(points: Points, shapes: Shape[], transform: T, loose?: number, score?: Uint8Array): Sifted
export function read(b: Uint8Array): Points
export function without(b: Uint8Array, gone: Uint8Array): Uint8Array
export function judge(p: Points): Judged
