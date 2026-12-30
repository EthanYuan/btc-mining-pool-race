import { createContext, useContext } from 'react'
import type { Connected } from './wallet.ts'

export type SelectedWallet = Connected & {
  address: string
  name: string
  disconnect: () => void
}
export const Wallet = createContext<{ connect: () => void; current?: SelectedWallet }>({ connect: () => {} })
export const useWallet = () => useContext(Wallet)
