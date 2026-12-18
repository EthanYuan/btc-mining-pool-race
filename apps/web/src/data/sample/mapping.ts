// Static Testnet4 fixtures. No keys. Group IDs use length-prefixed network and sorted script bytes.
import type { Group } from '../types.ts'

export const groups: Group[] = [
  {
    name: 'Kestrel',
    color: '#d1fd42',
    tags: ['/Kestrel/'],
    id: '0x5edc7727299d32a4611d185656c16edb6b801ca8b0f46665aec24e48f20bc5a8',
    members: [
      {
        script: '0x0014210d93c7e7499e91e14deec537acf45e8191af5f',
        address: 'tb1qyyxe83l8fx0frc2damzn0t85t6qert6l32lwaj',
      },
    ],
  },
  {
    name: 'Marlin',
    color: '#47d6e5',
    tags: ['/Marlin/'],
    id: '0x32cf986104eaae3f4d3c416a9833829f11d5d96bf710511a21aacf5c85f70637',
    members: [
      {
        script: '0x00140b91171be5fe2d628655b513078e8ae9f5061b44',
        address: 'tb1qpwg3wxl9lckk9pj4k5fs0r52a86svx6y30ehg2',
      },
      {
        script: '0x0014889df552ea37fa86b725e7525e75afb263ccdde0',
        address: 'tb1q3zwl25h2xlagdde9uaf9uad0kf3ueh0qe0z0tq',
      },
    ],
  },
  {
    name: 'Ember',
    color: '#ff9858',
    tags: ['/Ember/'],
    id: '0xfb6e58efadf32b8c0573fc5812f31773f11c8ad398a4ca513084bd3ab687362d',
    members: [
      {
        script: '0x0014ef8a633949b0d3f5a5ac34f61df161e07def6875',
        address: 'tb1qa79xxw2fkrfltfdvxnmpmutpup7776r4mfvunq',
      },
    ],
  },
  {
    name: 'Orchid',
    color: '#b999ff',
    tags: ['/Orchid/'],
    id: '0xc74253a467809ac1bf74663fdf9e7718e8d3fa859f143a028bf82fc6b662432d',
    members: [
      {
        script: '0x001457c098810f394294b70536f237708d56f8ba8dd1',
        address: 'tb1q2lqf3qg089pffdc9xmerwuyd2mut4rw3gf7xrv',
      },
    ],
  },
  {
    name: 'Basalt',
    color: '#e4c467',
    tags: [],
    id: '0x6cad651328ccd55423f0663957ac8a8a1fc3837aec0e4f1cc8b156ec420b58a8',
    members: [
      {
        script: '0x00144330837ce943194fc9d225ca6ed3304d1256f244',
        address: 'tb1qgvcgxl8fgvv5ljwjyh9xa5esf5f9dujycf96zm',
      },
    ],
  },
  {
    name: 'Frost',
    color: '#6ba8ff',
    tags: ['/Frost/'],
    id: '0x9b969f8f52108abf8ea9110e748522f53af8497885a96fd0d8927fd3f1fa6dfa',
    members: [
      {
        script: '0x001464cdf9153b548015db3b4f0e07ff874026933281',
        address: 'tb1qvnxlj9fm2jqptkemfu8q0lu8gqnfxv5p3pfs2n',
      },
      {
        script: '0x001454d2ca032283b02a48beb66319b6a6ba2f75081c',
        address: 'tb1q2nfv5qezswcz5j97ke33nd4xhghh2zqu4c5hjh',
      },
    ],
  },
  {
    name: 'Nova',
    color: '#fa81ae',
    tags: ['/Nova/'],
    id: '0x2f3625949ad0b525fd92313f2fb5a139a08553966db97df73cbf30330d40455c',
    members: [
      {
        script: '0x0014cb1d1271a61eeff9f56937ac184e5fb73b238b65',
        address: 'tb1qevw3yudxrmhlnatfx7kpsnjlkuaj8zm98hlyvh',
      },
    ],
  },
  {
    name: 'Delta',
    color: '#50df9f',
    tags: ['/Delta/'],
    id: '0xa9b1c7ac8080558e2f65b00a17821707c865ca4d3dc34969e9ca94ba5d5a7d1b',
    members: [
      {
        script: '0x51012a',
        address: '0x51012a',
      },
    ],
  },
]
export const mappingHash = '0x7e83136301a06bad9072374f3191347ee641d0dfa946aa460975b8272d3b2abd'
export const mappingBytes =
  '0xb50200002400000076000000e40000003201000082010000c20100002e0200007a02000052000000100000001b00000030000000070000004b65737472656c1500000008000000090000002f4b65737472656c2f2200000008000000160000000014210d93c7e7499e91e14deec537acf45e8191af5f6e000000100000001a0000002e000000060000004d61726c696e1400000008000000080000002f4d61726c696e2f400000000c000000260000001600000000140b91171be5fe2d628655b513078e8ae9f5061b44160000000014889df552ea37fa86b725e7525e75afb263ccdde04e00000010000000190000002c00000005000000456d6265721300000008000000070000002f456d6265722f2200000008000000160000000014ef8a633949b0d3f5a5ac34f61df161e07def687550000000100000001a0000002e000000060000004f72636869641400000008000000080000002f4f72636869642f220000000800000016000000001457c098810f394294b70536f237708d56f8ba8dd140000000100000001a0000001e00000006000000426173616c740400000022000000080000001600000000144330837ce943194fc9d225ca6ed3304d1256f2446c00000010000000190000002c0000000500000046726f73741300000008000000070000002f46726f73742f400000000c0000002600000016000000001464cdf9153b548015db3b4f0e07ff87402693328116000000001454d2ca032283b02a48beb66319b6a6ba2f75081c4c00000010000000180000002a000000040000004e6f76611200000008000000060000002f4e6f76612f2200000008000000160000000014cb1d1271a61eeff9f56937ac184e5fb73b238b653b00000010000000190000002c0000000500000044656c74611300000008000000070000002f44656c74612f0f000000080000000300000051012a'
