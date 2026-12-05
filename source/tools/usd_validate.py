"""Witness 10: OpenUSD's own validators (UsdValidation, every registered validator) on one stage.
Prints one JSON line. Run with the pxr that Blender bundles on PYTHONPATH:  python tools/usd_validate.py stage.usda"""
import json
import sys

from pxr import Usd, UsdValidation

reg = UsdValidation.ValidationRegistry()
vals = reg.GetOrLoadAllValidators()
stage = Usd.Stage.Open(sys.argv[1])
errs = UsdValidation.ValidationContext(vals).Validate(stage)
print(json.dumps({
    "usd": ".".join(map(str, Usd.GetVersion())),
    "validators": len(vals),
    "errors": [{"type": str(e.GetType()).split(".")[-1], "name": str(e.GetName()), "validator": e.GetValidator().GetMetadata().name if e.GetValidator() else None,
                "message": e.GetMessage()[:300]} for e in errs],
}))
