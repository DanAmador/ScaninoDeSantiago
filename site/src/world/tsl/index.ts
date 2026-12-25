import type * as THREE from 'three'
import { WebGLNodesHandler } from 'three/addons/tsl/WebGLNodesHandler.js'

/** Everything made with node materials (TSL) is loaded through here, in a script of its own, once the walk comes near it. */
export { Verge } from './verge'
/** One renderer for everything: node materials are drawn by the same WebGLRenderer that Spark needs. */
export const allowNodes = (gl: THREE.WebGLRenderer) => gl.setNodesHandler(new WebGLNodesHandler())
