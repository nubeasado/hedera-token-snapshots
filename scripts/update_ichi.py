import json
import csv
import os

def main():
    csv_path = '/Users/benjaminwhite/Documents/hedera-intel/ICHI Vaults.csv'
    json_path = '/Users/benjaminwhite/Documents/hedera-intel/server/known-accounts.json'
    
    if not os.path.exists(csv_path):
        print(f"CSV not found at {csv_path}")
        return

    with open(csv_path, 'r') as f:
        reader = csv.DictReader(f)
        vaults = list(reader)

    with open(json_path, 'r') as f:
        known = json.load(f)

    # We'll add these to a specific section for ICHI
    if 'ichi_vaults' not in known:
        known['ichi_vaults'] = {}

    for v in vaults:
        # Columns: V2 Pool address,ICHI Vault address,ICHI Vault deposit asset
        addr = v['ICHI Vault address'].strip()
        pool = v['V2 Pool address'].strip()
        asset = v['ICHI Vault deposit asset'].strip()
        
        known['ichi_vaults'][addr] = {
            "name": f"ICHI {asset} Vault",
            "type": "ichi",
            "pool": pool
        }

    with open(json_path, 'w') as f:
        json.dump(known, f, indent=2)

    print(f"Successfully integrated {len(vaults)} ICHI vaults into known-accounts.json")

if __name__ == "__main__":
    main()
