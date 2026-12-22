package com.odds_service.controller;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.odds_service.dto.OddResponse;
import com.odds_service.repository.OddRepo;

@RestController
@RequestMapping("/odds")
public class OddsController {

    private final OddRepo oddRepository;

    public OddsController(OddRepo oddRepository) {
        this.oddRepository = oddRepository;
    }

    @GetMapping("/match/{matchId}")
    public List<OddResponse> getOddsByMatch(@PathVariable Long matchId) {

        if (matchId <= 0) {
            throw new ResponseStatusException(
                HttpStatus.BAD_REQUEST,
                "El identificador del partido debe ser positivo"
            );
        }

        return oddRepository.findByMatchIdAndActiveTrue(matchId)
            .stream()
            .map(odd -> new OddResponse(
                odd.getId(),
                odd.getMatchId(),
                odd.getResultType(),
                odd.getValue(),
                true
            ))
            .toList();
    }
}
