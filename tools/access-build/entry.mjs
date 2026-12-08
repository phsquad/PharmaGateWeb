import MDBReader from 'mdb-reader';
import { Buffer } from 'buffer';
export function openAccessReader(arrayBuffer) {
    return new MDBReader(Buffer.from(new Uint8Array(arrayBuffer)));
}
