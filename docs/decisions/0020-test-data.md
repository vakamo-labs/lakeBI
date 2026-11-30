# ADR-0020: Golden dataset, TPC-DS, Global Retail demo

Status: accepted (2026-11-30)

## Context
Numbers must be provably right; the demo must look good.

## Decision
Hand-made golden dataset with hand-computed results per pattern and refusal; TPC-DS (small SF) with the Ossie spec's example model as scale/oracle test; synthetic Global Retail + HR demo sharing dim_country and dim_date. All loaded into Lakekeeper in the e2e matrix.

## Consequences
Generator scripts maintained in repo.
