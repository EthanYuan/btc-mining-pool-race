import { ccc } from '@ckb-ccc/core'

// CCC wraps the supplied client once to carry the selected fee rate.
export function isPinnedClient(signer: ccc.Client, selected: ccc.Client, pinned: ccc.Client) {
  return signer === selected && selected.addressPrefix === 'ckt' &&
    (selected === pinned || (ccc.Proxy.inner in selected && selected[ccc.Proxy.inner] === pinned))
}
