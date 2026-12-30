import { ccc } from '@ckb-ccc/connector-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SourceConfig } from '../data/networks.ts'
import { useCopy } from '../copy/index.ts'
import { acceptsSigner, canWrite } from '../wallet.ts'
import { isPinnedClient } from '../walletClient.ts'
import type { SelectedWallet } from '../walletContext.ts'
import testnet4 from '../../../../config/feed.example.json'
import testnet3 from '../../../../config/feed.testnet3.example.json'

type Props = { profile: SourceConfig; request: number; choose: (wallet?: SelectedWallet) => void }
export default function WalletPicker(props: Props) {
  const { profile } = props
  const zh = useCopy().zh
  const config = profile.key === 'testnet3' ? testnet3 : testnet4
  const client = useMemo(() => new ccc.ClientPublicTestnet({ url: config.ckbRpc, fallbacks: [] }), [config])
  const clients = useMemo(() => [{ name: 'CKB Testnet', client }], [client])
  const filter = useCallback(async ({ signer }: ccc.SignerInfo) =>
    signer instanceof ccc.SignerDummy || acceptsSigner(profile, signer), [profile])
  if (!canWrite(profile, false) || config.network !== profile.manifest.network) return null
  return (
    <ccc.Provider name="Blockrace" locale={zh ? 'zh-Hans' : 'en'} defaultClient={client}
      clientOptions={clients} signerFilter={filter}>
      <Connection {...props} pinned={client} />
    </ccc.Provider>
  )
}

function Connection({ profile, request, choose, pinned }: Props & { pinned: ccc.Client }) {
  const { open, disconnect, wallet, signerInfo, client } = ccc.useCcc()
  const [error, report] = useState<{ request: number; text: string }>()
  const zh = useCopy().zh
  useEffect(() => { open() }, [request, open])
  useEffect(() => {
    choose()
    if (!wallet || !signerInfo) return
    const { signer, name } = signerInfo
    let current = true
    async function read() {
      if (!isPinnedClient(signer.client, client, pinned) || !acceptsSigner(profile, signer) || !(await signer.isConnected()))
        throw Error('Incompatible testnet wallet')
      const address = await signer.getRecommendedAddressObj()
      if (address.prefix !== 'ckt') throw Error('Expected CKB Testnet')
      if (!current) return
      choose({
        name: wallet!.name + ' · ' + name, address: address.toString(),
        lockHash: address.script.hash(), signer, active: () => current,
        disconnect: () => { current = false; choose(); disconnect() },
      })
    }
    void read().catch(() => {
      if (current) {
        report({ request, text: zh ? '未能读取 CKB 测试网地址，请确认已连接所选账户后重试。' : 'Could not read the CKB testnet address. Check the selected account and reconnect.' })
        disconnect()
      }
    })
    return () => { current = false }
  }, [wallet, signerInfo, choose, profile, pinned, client, disconnect, zh, request])
  return error?.request === request ? <button className="wallet-notice" role="alert" onClick={() => report(undefined)}>{error.text}</button> : null
}
