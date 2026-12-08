import MDBReader from './mdb-reader.standalone.js';
import { Buffer } from './buffer.standalone.js';
export function openAccessReader(arrayBuffer) {
    return new MDBReader(Buffer.from(new Uint8Array(arrayBuffer)));
}