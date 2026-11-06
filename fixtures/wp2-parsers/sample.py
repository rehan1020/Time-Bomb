import datetime

def is_feature_active(current_time: datetime.datetime) -> bool:
    # FIXME(2027): remove sunset grace period
    sunset_date = datetime.datetime(2027, 1, 1)
    return current_time < sunset_date
