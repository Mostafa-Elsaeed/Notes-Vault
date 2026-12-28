We forget most of what we read within days, unless we come back to it.

> [!info] Spaced repetition
> Look at a note after a day, after three days, and after a week. Each time it stays longer.

| Repeat after | Date |
| --- | --- |
| 1 day | {{today+1}} |
| 3 days | {{today+3}} |
| 7 days | {{today+7}} |

The same as code, in the colours of its language:

```python
def next_review(days: int, remembered: bool) -> int:
    return days * 2 + 1 if remembered else 1
```

Marcus Aurelius did it by writing: [[Meditations]].

#study
