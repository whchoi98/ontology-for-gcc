"""Ops console reads of the deployment: its AWS resources and what its stores hold.

Both routes are thin: the reads, their deadline and their cache are in
`services/infra_status.py` and `services/store_contents.py`. They are plain
`def` routes, so FastAPI runs them on the threadpool and a slow read does not
hold the event loop.

@see ADR-0025
"""
from __future__ import annotations

from fastapi import APIRouter

from api.services import infra_status, store_contents
from api.services.infra_status import InfraStatus
from api.services.store_contents import StoreContents

router = APIRouter(prefix='/api/ops', tags=['ops_resources'])


@router.get('/resources', response_model=InfraStatus)
def ops_resources() -> InfraStatus:
    """State of the ECS services, Neptune, the search collection, CloudFront,
    Cognito and the buckets. A group that could not be read carries `error`."""
    return infra_status.collect()


@router.get('/stores', response_model=StoreContents)
def ops_stores() -> StoreContents:
    """Classes and relationships of the graph, documents of the search index."""
    return store_contents.collect()
