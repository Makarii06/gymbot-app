from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.database import get_db
from app.models import BodyMeasurement, User
from app.schemas import BodyMeasurementCreate, BodyMeasurementResponse

router = APIRouter(prefix="/api/measurements", tags=["Body Measurements"])


@router.get("/", response_model=List[BodyMeasurementResponse])
async def list_measurements(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(BodyMeasurement)
        .where(BodyMeasurement.user_id == current_user.id)
        .order_by(desc(BodyMeasurement.measurement_date), desc(BodyMeasurement.id))
    )
    return result.scalars().all()


@router.post("/", response_model=BodyMeasurementResponse, status_code=status.HTTP_201_CREATED)
async def upsert_measurement(
    payload: BodyMeasurementCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Створює або оновлює заміри тіла за обрану дату."""
    result = await db.execute(
        select(BodyMeasurement).where(
            BodyMeasurement.user_id == current_user.id,
            BodyMeasurement.measurement_date == payload.measurement_date,
        )
    )
    item = result.scalar_one_or_none()

    data = payload.model_dump(exclude_unset=True)
    if item:
        for field, value in data.items():
            if field != "measurement_date" and value is not None:
                setattr(item, field, value)
    else:
        item = BodyMeasurement(user_id=current_user.id, **data)
        db.add(item)

    await db.commit()
    await db.refresh(item)
    return item


@router.delete("/{measurement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_measurement(
    measurement_id: int,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    result = await db.execute(
        select(BodyMeasurement).where(
            BodyMeasurement.id == measurement_id,
            BodyMeasurement.user_id == current_user.id,
        )
    )
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Замір не знайдено")

    await db.delete(item)
    await db.commit()
    return None
